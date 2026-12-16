import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import { CANONICAL_HR_FIELDS } from './institutional-returns.registry';

@Injectable()
export class StaffFieldAiService {
  private readonly logger = new Logger(StaffFieldAiService.name);
  private readonly client: OpenAI | null;
  private readonly model = process.env.STAFF_FIELD_AI_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini';
  private readonly allowedKeys = new Set(CANONICAL_HR_FIELDS.map((field) => field.key));

  constructor() {
    const apiKey = process.env.OPENAI_API_KEY;
    this.client = apiKey && process.env.STAFF_FIELD_AI_ENABLED !== 'false' ? new OpenAI({ apiKey }) : null;
  }

  async interpretHeaders(headers: string[]): Promise<Record<string, { key: string; confidence: number }>> {
    if (!this.client || !headers.length) return {};
    const uniqueHeaders = [...new Set(headers.map((header) => String(header || '').trim()).filter(Boolean))].slice(0, 100);
    if (!uniqueHeaders.length) return {};
    const catalogue = CANONICAL_HR_FIELDS.map((field) => `${field.key}: ${field.label} (${field.aliases.join(', ')})`).join('\n');
    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Map spreadsheet headers to the closest canonical staff return field. Return only JSON in the form {"mappings":[{"header":"...","key":"...","confidence":0.0}]} and use null for an uncertain key.' },
          { role: 'user', content: `Canonical fields:\n${catalogue}\n\nSpreadsheet headers:\n${JSON.stringify(uniqueHeaders)}` },
        ],
      });
      const content = response.choices[0]?.message?.content;
      if (!content) return {};
      const parsed = JSON.parse(content) as any;
      const mappings = Array.isArray(parsed?.mappings) ? parsed.mappings : [];
      const result: Record<string, { key: string; confidence: number }> = {};
      for (const mapping of mappings) {
        const header = String(mapping?.header || '').trim();
        const key = String(mapping?.key || '').trim();
        const confidence = Number(mapping?.confidence || 0);
        if (header && this.allowedKeys.has(key) && Number.isFinite(confidence) && confidence >= 0.7) result[header] = { key, confidence: Math.min(1, confidence) };
      }
      return result;
    } catch (error: any) {
      this.logger.warn(`AI field interpretation unavailable: ${error?.message || error}`);
      return {};
    }
  }
}
