import { Injectable, Logger } from '@nestjs/common';
import { CANONICAL_HR_FIELDS } from './institutional-returns.registry';
import { AiClient } from '../../lib/ai/client';

@Injectable()
export class StaffFieldAiService {
  private readonly logger = new Logger(StaffFieldAiService.name);
  private readonly allowedKeys = new Set(CANONICAL_HR_FIELDS.map((field) => field.key));

  constructor(private readonly ai: AiClient) {}

  async interpretHeaders(headers: string[]): Promise<Record<string, { key: string; confidence: number }>> {
    if (process.env.STAFF_FIELD_AI_ENABLED === 'false' || !headers.length) return {};
    const uniqueHeaders = [...new Set(headers.map((header) => String(header || '').trim()).filter(Boolean))].slice(0, 100);
    if (!uniqueHeaders.length) return {};
    const catalogue = CANONICAL_HR_FIELDS.map((field) => `${field.key}: ${field.label} (${field.aliases.join(', ')})`).join('\n');
    try {
      const response = await this.ai.generateText({
        feature: 'staff-field.interpret-headers', maxOutputTokens: 1000, temperature: 0, json: true, allowFallback: false, sensitive: true,
        messages: [
          { role: 'system', content: 'Map spreadsheet headers to the closest canonical staff return field. Return only JSON in the form {"mappings":[{"header":"...","key":"...","confidence":0.0}]} and use null for an uncertain key.' },
          { role: 'user', content: `Canonical fields:\n${catalogue}\n\nSpreadsheet headers:\n${JSON.stringify(uniqueHeaders)}` },
        ],
      });
      const content = response.content;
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
