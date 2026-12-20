import { CredentialDeliveryService } from './credential-delivery.service';

describe('CredentialDeliveryService SMS delivery', () => {
  it('never calls the SMS provider for missing or invalid numbers', async () => {
    const prisma = { credentialDeliveryLog: { create: jest.fn() } };
    const smsProviderFactory = { getSchoolSmsProvider: jest.fn() };
    const service = new CredentialDeliveryService(prisma as any, {} as any, {} as any, smsProviderFactory as any);

    await expect(service.sendSmsMessage('', 'credentials')).resolves.toMatchObject({ success: false });
    await expect(service.sendSmsMessage('07712', 'credentials')).resolves.toMatchObject({ success: false });

    expect(smsProviderFactory.getSchoolSmsProvider).not.toHaveBeenCalled();
  });

  it('sends a valid normalized phone through the real messaging provider', async () => {
    const prisma = { credentialDeliveryLog: { create: jest.fn() } };
    const smsProvider = { send: jest.fn().mockResolvedValue({ success: true, messageId: 'provider-id' }) };
    const smsProviderFactory = { getSchoolSmsProvider: jest.fn().mockResolvedValue(smsProvider) };
    const service = new CredentialDeliveryService(prisma as any, {} as any, {} as any, smsProviderFactory as any);

    await expect(service.sendSmsMessage('0977 123 456', 'credentials', 'school-1')).resolves.toEqual({ success: true, messageId: 'provider-id' });
    expect(smsProvider.send).toHaveBeenCalledWith({ to: '+260977123456', body: 'credentials' });
  });
});
