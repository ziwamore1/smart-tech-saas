import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import { PrismaService } from '../../prisma/prisma.service';

export type AiMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type GenerateTextOptions = {
  feature: string;
  schoolId?: string | null;
  userId?: string | null;
  messages: AiMessage[];
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  json?: boolean;
  allowFallback?: boolean;
  sensitive?: boolean;
};

export type GenerateTextResult = {
  content: string;
  provider: 'openai' | 'gemini' | 'groq';
  model: string;
};

type Provider = 'openai' | 'gemini' | 'groq';
type ProviderState = { unavailableUntil: number; lastError?: string; lastErrorAt?: Date; lastProvider?: Provider };

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const OPENAI_COOLDOWN_MS = 60 * 60 * 1000;
const GROQ_MAX_OUTPUT_TOKENS = 1200;
const GROQ_MAX_PROMPT_CHARS = 24000;

@Injectable()
export class AiClient {
  private readonly logger = new Logger(AiClient.name);
  private readonly openai?: OpenAI;
  private readonly gemini?: GoogleGenAI;
  private readonly groq?: OpenAI;
  private readonly state: Record<Provider, ProviderState> = {
    openai: { unavailableUntil: 0 },
    gemini: { unavailableUntil: 0 },
    groq: { unavailableUntil: 0 },
  };

  constructor(private readonly config: ConfigService, private readonly prisma: PrismaService) {
    const openAiKey = this.config.get<string>('OPENAI_API_KEY');
    const geminiKey = this.config.get<string>('GEMINI_API_KEY');
    const groqKey = this.config.get<string>('GROQ_API_KEY');
    if (openAiKey) this.openai = new OpenAI({ apiKey: openAiKey, timeout: 30000, maxRetries: 0 });
    if (geminiKey) this.gemini = new GoogleGenAI({ apiKey: geminiKey });
    if (groqKey) this.groq = new OpenAI({ apiKey: groqKey, baseURL: 'https://api.groq.com/openai/v1', timeout: 30000, maxRetries: 0 });
  }

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    // Sensitive calls still redact audit errors, but an explicit fallback opt-in
    // must be honored so features can use the configured provider chain.
    const allowFallback = options.allowFallback === true || (options.allowFallback !== false && options.sensitive !== true);
    const openAiModel = options.model || this.config.get<string>('OPENAI_MODEL') || DEFAULT_OPENAI_MODEL;
    const geminiModel = this.config.get<string>('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
    const groqModel = this.config.get<string>('GROQ_MODEL') || 'openai/gpt-oss-120b';
    const groqFallbackModel = this.config.get<string>('GROQ_FALLBACK_MODEL') || 'openai/gpt-oss-20b';
    const providers: Provider[] = allowFallback ? ['openai', 'gemini', 'groq'] : ['openai'];
    let lastError: unknown;

    for (const provider of providers) {
      if (!this.isConfigured(provider) || this.isUnavailable(provider)) continue;
      const model = provider === 'openai' ? openAiModel : provider === 'gemini' ? geminiModel : groqModel;
      try {
        const content = provider === 'openai'
          ? await this.generateOpenAi(options, model)
          : provider === 'gemini'
            ? await this.generateGemini(options, model)
            : await this.generateGroq(options, model);
        await this.audit(options, provider, model, true);
        this.state[provider].lastProvider = provider;
        return { content, provider, model };
      } catch (error) {
        lastError = error;
        const message = this.errorMessage(error);
        this.state[provider].lastError = message;
        this.state[provider].lastErrorAt = new Date();
        if (provider === 'openai' && this.isOpenAiBillingFailure(error)) {
          this.state.openai.unavailableUntil = Date.now() + OPENAI_COOLDOWN_MS;
          this.logger.error(`OpenAI unavailable for one hour: ${message}`);
        } else {
          this.logger.error(`${provider} AI call failed for ${options.feature}: ${message}`);
        }
        await this.audit(options, provider, model, false, message);
        if (provider === 'groq' && this.isRateLimit(error)) {
          const fallbackModel = groqFallbackModel;
          try {
            const content = await this.generateGroq(options, fallbackModel);
            await this.audit(options, 'groq', fallbackModel, true);
            this.state.groq.lastProvider = 'groq';
            return { content, provider: 'groq', model: fallbackModel };
          } catch (fallbackError) {
            lastError = fallbackError;
            this.state.groq.lastError = this.errorMessage(fallbackError);
            this.state.groq.lastErrorAt = new Date();
            await this.audit(options, 'groq', fallbackModel, false, this.errorMessage(fallbackError));
          }
        }
      }
    }

    throw new Error(lastError && (this.isRateLimit(lastError) || this.isGeminiQuotaFailure(lastError))
      ? 'AI is busy/unavailable, try again later'
      : 'AI is currently unavailable');
  }

  async getStatus(schoolId?: string | null) {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    const calls = await this.prisma.aiCallLog.groupBy({
      by: ['provider', 'success'],
      where: { ...(schoolId ? { schoolId } : {}), createdAt: { gte: since } },
      _count: { _all: true },
    });
    const latest = await this.prisma.aiCallLog.findFirst({
      where: schoolId ? { schoolId } : undefined,
      orderBy: { createdAt: 'desc' },
      select: { provider: true, model: true, success: true, error: true, createdAt: true, feature: true },
    });
    return {
      openai: { configured: Boolean(this.openai), unavailableUntil: this.state.openai.unavailableUntil || null, lastError: this.state.openai.lastError ? 'Provider temporarily unavailable' : null },
      gemini: { configured: Boolean(this.gemini), unavailableUntil: this.state.gemini.unavailableUntil || null, lastError: this.state.gemini.lastError ? 'Provider temporarily unavailable' : null },
      groq: { configured: Boolean(this.groq), unavailableUntil: this.state.groq.unavailableUntil || null, lastError: this.state.groq.lastError ? 'Provider temporarily unavailable' : null },
      lastProviderUsed: latest?.provider || this.state.openai.lastProvider || this.state.gemini.lastProvider || this.state.groq.lastProvider || null,
      lastError: latest?.error ? 'Provider error recorded' : null,
      latestCall: latest ? { ...latest, error: latest.error ? 'Provider error recorded' : null } : null,
      callsToday: calls.reduce((result, row) => ({ ...result, [row.provider]: (result[row.provider] || 0) + row._count._all }), {} as Record<string, number>),
    };
  }

  private async generateOpenAi(options: GenerateTextOptions, model: string) {
    if (!this.openai) throw new Error('OpenAI is not configured');
    const response = await this.openai.chat.completions.create({
      model,
      messages: options.messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxOutputTokens ?? 800,
      ...(options.json ? { response_format: { type: 'json_object' as const } } : {}),
    });
    const content = response.choices[0]?.message?.content?.trim();
    if (!content) throw new Error('OpenAI returned no content');
    return content;
  }

  private async generateGemini(options: GenerateTextOptions, model: string) {
    if (!this.gemini) throw new Error('Gemini is not configured');
    const system = options.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n');
    const contents = options.messages.filter((message) => message.role !== 'system').map((message) => `${message.role.toUpperCase()}: ${message.content}`).join('\n\n');
    const response = await this.gemini.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: system || undefined,
        temperature: options.temperature ?? 0.2,
        maxOutputTokens: options.maxOutputTokens ?? 800,
        ...(options.json ? { responseMimeType: 'application/json' } : {}),
      },
    });
    const content = response.text?.trim();
    if (!content) throw new Error('Gemini returned no content');
    return content;
  }

  private async generateGroq(options: GenerateTextOptions, model: string) {
    if (!this.groq) throw new Error('Groq is not configured');
    const totalPromptChars = options.messages.reduce((total, message) => total + message.content.length, 0);
    if (totalPromptChars > GROQ_MAX_PROMPT_CHARS && /exam|lesson|document|report/i.test(options.feature)) {
      throw new Error('Groq prompt exceeds the safe free-tier limit for this long-document feature');
    }
    const messages = this.truncateMessagesForGroq(options.messages);
    const response = await this.groq.chat.completions.create({
      model,
      messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: Math.min(options.maxOutputTokens ?? 800, GROQ_MAX_OUTPUT_TOKENS),
      ...(options.json ? { response_format: { type: 'json_object' as const } } : {}),
    });
    const content = response.choices[0]?.message?.content?.trim();
    if (!content) throw new Error('Groq returned no content');
    return content;
  }

  private truncateMessagesForGroq(messages: AiMessage[]): AiMessage[] {
    let remaining = GROQ_MAX_PROMPT_CHARS;
    return messages.map((message) => {
      if (remaining <= 0) return { ...message, content: '[Prompt truncated for Groq free-tier limits]' };
      const content = message.content.slice(0, remaining);
      remaining -= content.length;
      return content.length === message.content.length ? message : { ...message, content: `${content}\n[Prompt truncated for Groq free-tier limits]` };
    });
  }

  private async audit(options: GenerateTextOptions, provider: Provider, model: string, success: boolean, error?: string) {
    await this.prisma.aiCallLog.create({
      data: {
        schoolId: options.schoolId || null,
        userId: options.userId || null,
        feature: options.feature,
        provider,
        model,
        success,
        error: options.sensitive ? (success ? null : 'Sensitive AI call failed') : (error || null),
        sensitive: options.sensitive === true,
      },
    }).catch((auditError) => this.logger.error(`Could not write AI audit log: ${this.errorMessage(auditError)}`));
  }

  private isConfigured(provider: Provider) { return provider === 'openai' ? Boolean(this.openai) : provider === 'gemini' ? Boolean(this.gemini) : Boolean(this.groq); }
  private isUnavailable(provider: Provider) { return this.state[provider].unavailableUntil > Date.now(); }
  private errorMessage(error: unknown) { return String((error as any)?.message || error || 'Unknown AI error'); }
  private isGeminiQuotaFailure(error: unknown) { const value = `${(error as any)?.status || ''} ${this.errorMessage(error)}`.toLowerCase(); return value.includes('429') || value.includes('resource_exhausted') || value.includes('quota'); }
  private isRateLimit(error: unknown) { const value = `${(error as any)?.status || ''} ${(error as any)?.code || ''} ${this.errorMessage(error)}`.toLowerCase(); return value.includes('429') || value.includes('rate_limit') || value.includes('resource_exhausted'); }
  private isOpenAiBillingFailure(error: unknown) {
    const value = `${(error as any)?.status || ''} ${(error as any)?.code || ''} ${this.errorMessage(error)}`.toLowerCase();
    return value.includes('insufficient_quota') || value.includes('credit_balance_exhausted') || value.includes('spend limit') || value.includes('billing') || (value.includes('429') && value.includes('quota'));
  }
}
