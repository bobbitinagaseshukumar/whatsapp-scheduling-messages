import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrevoHttpEmailSender } from '../src/integrations/brevo/brevoClient';

describe('BrevoHttpEmailSender', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-discovers and caches an active verified sender when BREVO_SENDER_EMAIL is omitted', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            senders: [
              { id: 1, name: 'other app', email: 'other@example.com', active: true },
              {
                id: 5,
                name: 'whatsapp scheduling messages',
                email: 'verified-wa@example.com',
                active: true,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: '<msg-1@brevo>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ messageId: '<msg-2@brevo>' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const sender = new BrevoHttpEmailSender({
      BREVO_API_KEY: 'xkeysib-test-key',
      BREVO_SENDER_EMAIL: undefined,
      BREVO_SENDER_NAME: 'WhatsApp Scheduler',
    });

    const first = await sender.sendEmail({
      toEmail: 'user@example.com',
      subject: 'OTP Code',
      htmlContent: '<p>123456</p>',
      textContent: '123456',
      category: 'EMAIL_VERIFICATION_OTP',
    });
    expect(first).toMatchObject({ status: 'SENT', messageId: '<msg-1@brevo>' });

    const second = await sender.sendEmail({
      toEmail: 'user@example.com',
      subject: 'OTP Code 2',
      htmlContent: '<p>654321</p>',
      textContent: '654321',
      category: 'EMAIL_VERIFICATION_OTP',
    });
    expect(second).toMatchObject({ status: 'SENT', messageId: '<msg-2@brevo>' });

    // 1 call to /v3/senders + 2 calls to /v3/smtp/email
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const sendBody = JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body)) as {
      sender: { email: string; name: string };
    };
    expect(sendBody.sender).toEqual({
      email: 'verified-wa@example.com',
      name: 'WhatsApp Scheduler',
    });
  });

  it('returns NOT_CONFIGURED when no active verified sender exists on Brevo', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ senders: [{ id: 1, email: 'pending@x.com', active: false }] }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const sender = new BrevoHttpEmailSender({
      BREVO_API_KEY: 'xkeysib-test-key',
      BREVO_SENDER_EMAIL: undefined,
      BREVO_SENDER_NAME: 'WhatsApp Scheduler',
    });

    const result = await sender.sendEmail({
      toEmail: 'user@example.com',
      subject: 'OTP Code',
      htmlContent: '<p>123456</p>',
      textContent: '123456',
      category: 'EMAIL_VERIFICATION_OTP',
    });
    expect(result.status).toBe('NOT_CONFIGURED');
  });
});
