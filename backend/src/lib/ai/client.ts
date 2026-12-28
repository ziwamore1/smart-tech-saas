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
  provider: 'openai' | 'gemini';
  model: string;
};

type ProviderState = { unavailableUntil: number; lastError?: string; lastErrorAt?: Date; lastProvider?: 'openai' | 'gemini' };

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const OPENAI_COOLDOWN_MS = 60 * 60 * 1000;

@Injectable()
export class AiClient {
  private readonly logger = new Logger(AiClient.name);
  private readonly openai?: OpenAI;
  private readonly gemini?: GoogleGenAI;
  private readonly state: Record<'openai' | 'gemini', ProviderState> = {
    openai: { unavailableUntil: 0 },
    gemini: { unavailableUntil: 0 },
  };

  constructor(private readonly config: ConfigService, private readonly prisma: PrismaService) {
    const openAiKey = this.config.get<string>('OPENAI_API_KEY');
    const geminiKey = this.config.get<string>('GEMINI_API_KEY');
    if (openAiKey) this.openai = new OpenAI({ apiKey: openAiKey, timeout: 30000, maxRetries: 0 });
    if (geminiKey) this.gemini = new GoogleGenAI({ apiKey: geminiKey });
  }

  async generateText(options: GenerateTextOptions): Promise<GenerateTextResult> {
    const allowFallback = options.allowFallback !== false && options.sensitive !== true;
    const openAiModel = options.model || this.config.get<string>('OPENAI_MODEL') || DEFAULT_OPENAI_MODEL;
    const geminiModel = this.config.get<string>('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
    const providers: Array<'openai' | 'gemini'> = allowFallback ? ['openai', 'gemini'] : ['openai'];
    let lastError: unknown;

    for (const provider of providers) {
      if (!this.isConfigured(provider) || this.isUnavailable(provider)) continue;
      const model = provider === 'openai' ? openAiModel : geminiModel;
      try {
        const content = provider === 'openai'
          ? await this.generateOpenAi(options, model)
          : await this.generateGemini(options, model);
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
        if (provider === 'gemini' && this.isGeminiQuotaFailure(error)) {
          throw new Error('AI is busy/unavailable, try again later');
        }
        if (!allowFallback || provider === 'gemini') throw error;
      }
    }

    const message = lastError && this.isGeminiQuotaFailure(lastError) ? 'AI is busy/unavailable, try again later' : 'AI is currently unavailable';
    throw new Error(message);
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
      openai: { configured: Boolean(this.openai), unavailableUntil: this.state.openai.unavailableUntil || null, lastError: this.state.openai.lastError || null },
      gemini: { configured: Boolean(this.gemini), unavailableUntil: this.state.gemini.unavailableUntil || null, lastError: this.state.gemini.lastError || null },
      lastProviderUsed: latest?.provider || this.state.openai.lastProvider || this.state.gemini.lastProvider || null,
      lastError: latest?.error || this.state.openai.lastError || this.state.gemini.lastError || null,
      latestCall: latest,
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

  private async audit(options: GenerateTextOptions, provider: 'openai' | 'gemini', model: string, success: boolean, error?: string) {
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

  private isConfigured(provider: 'openai' | 'gemini') { return provider === 'openai' ? Boolean(this.openai) : Boolean(this.gemini); }
  private isUnavailable(provider: 'openai' | 'gemini') { return this.state[provider].unavailableUntil > Date.now(); }
  private errorMessage(error: unknown) { return String((error as any)?.message || error || 'Unknown AI error'); }
  private isGeminiQuotaFailure(error: unknown) { const value = `${(error as any)?.status || ''} ${this.errorMessage(error)}`.toLowerCase(); return value.includes('429') || value.includes('resource_exhausted') || value.includes('quota'); }
  private isOpenAiBillingFailure(error: unknown) {
    const value = `${(error as any)?.status || ''} ${(error as any)?.code || ''} ${this.errorMessage(error)}`.toLowerCase();
    return value.includes('insufficient_quota') || value.includes('credit_balance_exhausted') || value.includes('spend limit') || value.includes('billing') || (value.includes('429') && value.includes('quota'));
  }
}
