import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';
import { EncryptionService } from '../../security/encryption.service';
import { BeemService } from '../../../beem/beem.service';
import { TwilioService } from '../../../twilio/twilio.service';
import { SmsProvider } from '../../interfaces/provider.interface';
import { BeemAdapter } from './adapters/beem.adapter';
import { TwilioAdapter } from './adapters/twilio.adapter';
import { AfricasTalkingAdapter } from './adapters/africastalking.adapter';
import { InfobipAdapter } from './adapters/infobip.adapter';
import { ZamtelAdapter } from './adapters/zamtel.adapter';
import { ZamtelBulkSmsAdapter } from './adapters/zamtel-bulk.adapter';
import { MtnAdapter } from './adapters/mtn.adapter';
import { AirtelAdapter } from './adapters/airtel.adapter';

type AdapterConstructor = new (...args: any[]) => SmsProvider;
const ALLOWED_SMS_PROVIDERS = new Set(['zamtel', 'zamtel-bulk']);

@Injectable()
export class SmsProviderFactory {
  private readonly logger = new Logger(SmsProviderFactory.name);
  private readonly registry = new Map<string, AdapterConstructor>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly encryptionService: EncryptionService,
    private readonly beemService: BeemService,
    private readonly twilioService: TwilioService,
  ) {
    this.registry.set('beem', BeemAdapter);
    this.registry.set('twilio', TwilioAdapter);
    this.registry.set('africastalking', AfricasTalkingAdapter);
    this.registry.set('infobip', InfobipAdapter);
    this.registry.set('zamtel', ZamtelAdapter);
    this.registry.set('zamtel-bulk', ZamtelBulkSmsAdapter);
    this.registry.set('mtn', MtnAdapter);
    this.registry.set('airtel', AirtelAdapter);
  }

  async getProvider(providerId: string): Promise<SmsProvider> {
    if (providerId.startsWith('env:')) {
      const type = providerId.slice(4);
      if (!ALLOWED_SMS_PROVIDERS.has(type)) {
        throw new Error(`SMS provider "${type}" is disabled. Only Zamtel providers are allowed.`);
      }
      if (type === 'twilio') {
        return new TwilioAdapter(this.twilioService) as SmsProvider;
      }
      if (type === 'beem') {
        return new BeemAdapter(this.beemService) as SmsProvider;
      }
      if (type === 'zamtel' || type === 'zamtel-bulk') {
        const Ctor = this.registry.get(type)!;
        return new Ctor({
          apiKey: this.configService.get<string>('ZAMTEL_API_KEY'),
          apiSecret: this.configService.get<string>('ZAMTEL_API_SECRET'),
          senderId: this.configService.get<string>('ZAMTEL_SENDER_ID', 'SMARTTECH'),
          baseUrl: this.configService.get<string>('ZAMTEL_BASE_URL'),
        }) as SmsProvider;
      }
      throw new Error(`Unsupported env-configured provider type: "${type}"`);
    }

    const record = await this.prisma.commCloudProvider.findUnique({
      where: { id: providerId },
    });

    if (!record) {
      throw new Error(`CommCloudProvider with id "${providerId}" not found`);
    }

    if (!ALLOWED_SMS_PROVIDERS.has(record.providerType.toLowerCase().trim())) {
      throw new Error(`SMS provider "${record.providerType}" is disabled. Only Zamtel providers are allowed.`);
    }

    if (!record.isActive) {
      throw new Error(`CommCloudProvider "${record.name}" is inactive`);
    }

    return this.buildAdapter(record as any);
  }

  async getAllProviders(): Promise<SmsProvider[]> {
    const records = await this.prisma.commCloudProvider.findMany({
      where: { channel: 'SMS', isActive: true, providerType: { in: [...ALLOWED_SMS_PROVIDERS] } },
      orderBy: { priority: 'asc' },
    });

    return Promise.all(records.map((r) => this.buildAdapter(r as any)));
  }

  /**
   * Resolve SMS provider from a school's CommunicationSettings.
   * Returns null if the school has no SMS provider configured or if it's disabled.
   * School credentials take precedence over system-level defaults.
   *
   * For Twilio/Beem, the existing adapters use service instances (which read env vars),
   * so school-level credentials for those providers route through env: prefix.
   * For other providers (Zamtel, Zamtel-Bulk, MTN, Airtel, etc.), school credentials
   * are passed directly to the adapter constructor.
   */
  async getSchoolSmsProvider(schoolId: string): Promise<SmsProvider | null> {
    const settings = await this.prisma.communicationSettings.findUnique({
      where: { schoolId },
    });

    if (!settings?.smsEnabled || !settings.smsProvider) {
      this.logger.debug(`School ${schoolId} has no SMS provider configured or SMS is disabled`);
      return null;
    }

    const providerType = settings.smsProvider.toLowerCase().trim();
    this.logger.debug(`Resolving school ${schoolId} SMS provider: ${providerType}`);

    if (!ALLOWED_SMS_PROVIDERS.has(providerType)) {
      this.logger.warn(`SMS provider ${providerType} is disabled. Only Zamtel providers are allowed.`);
      return null;
    }

    try {
      if (providerType === 'twilio') {
        return new TwilioAdapter(this.twilioService) as SmsProvider;
      }

      if (providerType === 'beem') {
        return new BeemAdapter(this.beemService) as SmsProvider;
      }

      const Ctor = this.registry.get(providerType);
      if (!Ctor) {
        this.logger.warn(`No adapter registered for school SMS provider type "${providerType}"`);
        return null;
      }

      const config: Record<string, any> = {
        apiKey: this.decryptIfEncrypted(settings.smsApiKey || ''),
        apiSecret: this.decryptIfEncrypted(settings.smsApiSecret || ''),
        senderId: settings.smsSenderId || '',
      };

      return new Ctor(config) as SmsProvider;
    } catch (error) {
      this.logger.error(`Failed to build school SMS adapter for ${schoolId}: ${error.message}`);
      return null;
    }
  }

  getProviderByType(type: string): SmsProvider | null {
    const normalized = type.toLowerCase().trim();
    if (!ALLOWED_SMS_PROVIDERS.has(normalized)) {
      this.logger.warn(`SMS provider ${normalized} is disabled. Only Zamtel providers are allowed.`);
      return null;
    }
    const Ctor = this.registry.get(normalized);

    if (!Ctor) {
      this.logger.warn(`No adapter registered for provider type "${type}"`);
      return null;
    }

    if (normalized === 'beem') {
      return new Ctor(this.beemService) as SmsProvider;
    }

    if (normalized === 'twilio') {
      return new Ctor(this.twilioService) as SmsProvider;
    }

    const apiKey = this.configService.get<string>(`${normalized.toUpperCase()}_API_KEY`);
    const username = this.configService.get<string>(`${normalized.toUpperCase()}_USERNAME`);
    const baseUrl = this.configService.get<string>(`${normalized.toUpperCase()}_BASE_URL`);
    const from = this.configService.get<string>(`${normalized.toUpperCase()}_FROM`);

    if (!apiKey) {
      this.logger.warn(`No API key configured for provider type "${type}" via env`);
      return null;
    }

    return new Ctor({ apiKey, username, baseUrl, from }) as SmsProvider;
  }

  private buildAdapter(record: {
    id: string;
    providerType: string;
    credentials?: Record<string, any> | null;
    config?: Record<string, any> | null;
  }): SmsProvider {
    const type = record.providerType.toLowerCase().trim();
    if (!ALLOWED_SMS_PROVIDERS.has(type)) {
      throw new Error(`SMS provider "${record.providerType}" is disabled. Only Zamtel providers are allowed.`);
    }
    const Ctor = this.registry.get(type);

    if (!Ctor) {
      throw new Error(`Unsupported SMS provider type: "${record.providerType}"`);
    }

    if (type === 'beem') {
      return new Ctor(this.beemService) as SmsProvider;
    }

    if (type === 'twilio') {
      return new Ctor(this.twilioService) as SmsProvider;
    }

    const rawCredentials = this.resolveCredentials(record);
    return new Ctor(rawCredentials) as SmsProvider;
  }

  private resolveCredentials(record: {
    credentials?: Record<string, any> | null;
    config?: Record<string, any> | null;
  }): Record<string, any> {
    const creds: Record<string, any> = { ...(record.credentials || {}), ...(record.config || {}) };

    for (const [key, value] of Object.entries(creds)) {
      if (typeof value === 'string' && value.startsWith('enc:')) {
        try {
          creds[key] = this.encryptionService.decrypt(value.slice(4));
        } catch (err) {
          this.logger.warn(`Failed to decrypt credential "${key}": ${err.message}`);
        }
      }
    }

    return creds;
  }

  private decryptIfEncrypted(value: string): string {
    if (!value) return value;
    if (value.startsWith('enc:')) {
      try {
        return this.encryptionService.decrypt(value.slice(4));
      } catch (err) {
        this.logger.warn(`Failed to decrypt value: ${err.message}`);
        return value;
      }
    }
    return value;
  }
}
