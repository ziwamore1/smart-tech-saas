import { EmailService } from './email.service';

describe('EmailService class results report', () => {
  it('uses the standard Smart Tech branded wrapper and includes delivery actions', async () => {
    const service = new EmailService();
    const sendMail = jest.spyOn(service, 'sendMail').mockResolvedValue(undefined);

    await service.sendClassResultsDeliveryReport('teacher@example.com', {
      teacherName: 'Teacher One',
      className: 'Grade 10A',
      termName: 'Term 2',
      schoolName: 'Sample School',
      batchId: 'RESULTS-1',
      stats: [{ label: 'Class enrollment', value: 30 }],
      successful: [{ learner: 'Learner One', admission: 'A1', parentDelivery: 'Parent One (+260970000001)' }],
      notSent: [{ learner: 'Learner Two', admission: 'A2', reason: 'Invalid parent phone number.', action: 'Update the parent phone number, then retry.' }],
    });

    expect(sendMail).toHaveBeenCalledWith('teacher@example.com', 'Results delivery report - Grade 10A - Term 2', expect.any(String));
    const html = sendMail.mock.calls[0][2] as string;
    expect(html).toContain('Smart Tech');
    expect(html).toContain('Education Management System');
    expect(html).toContain('Results Delivery Report');
    expect(html).toContain('Update the parent phone number, then retry.');
  });
});
