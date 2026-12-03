/**
 * Delivers a stored submission to the Artizia team:
 *   - Email (SMTP via Nodemailer) with the PDF spec sheet attached.
 *   - Webhook (JSON POST, HMAC-signed) — e.g. Google Sheets via Apps Script, a CRM, Zapier/Make.
 * Each channel's outcome is recorded on the submission so nothing fails silently.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import { specSections, type SubmissionRecord } from '../../shared/spec';
import { isEmailConfigured, type AppConfig } from '../config';
import type { SubmissionRow, SubmissionStore } from '../db';
import { renderEmailHtml, renderEmailText } from './specHtml';

export interface Notifier {
  deliver(submissionId: number): Promise<void>;
}

export function adminLink(config: AppConfig, reference: string): string | undefined {
  return config.publicBaseUrl && config.admin ? `${config.publicBaseUrl}/admin/submissions/${reference}` : undefined;
}

export function createNotifier(config: AppConfig, store: SubmissionStore, log: (msg: string) => void = console.log): Notifier {
  const transporter = isEmailConfigured(config)
    ? nodemailer.createTransport({
        host: config.email.smtp!.host,
        port: config.email.smtp!.port,
        secure: config.email.smtp!.secure,
        auth: config.email.smtp!.user ? { user: config.email.smtp!.user, pass: config.email.smtp!.pass } : undefined,
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 30000,
      })
    : null;

  async function sendEmail(row: SubmissionRow, record: SubmissionRecord): Promise<void> {
    if (!transporter) {
      store.setDelivery(row.id, 'email', 'not_configured', `Missing: ${config.email.missing.join(', ')}`);
      return;
    }
    const sections = specSections(record, { timeZone: config.timeZone });
    const links = { admin: adminLink(config, row.reference) };
    const attachments: Mail.Attachment[] = [];
    if (row.pdf_path && fs.existsSync(row.pdf_path)) {
      attachments.push({ filename: `Artizia-Specification-${row.reference}.pdf`, path: row.pdf_path, contentType: 'application/pdf' });
    }
    const files = store.files(row.id);
    const total = files.reduce((a, f) => a + f.size, 0);
    const uploadsDir = path.join(config.dataDir, 'uploads', row.reference);
    if (files.length && total <= config.email.attachUploadsMaxMb * 1024 * 1024) {
      for (const f of files) attachments.push({ filename: f.original_name, path: path.join(uploadsDir, f.stored_name), contentType: f.mime });
    }
    const filesNote = files.length && total > config.email.attachUploadsMaxMb * 1024 * 1024
      ? `\n\nUploaded files (${files.length}) were too large to attach; download them from the admin dashboard.`
      : '';
    const c = record.client;
    await transporter.sendMail({
      from: config.email.from,
      to: config.email.to,
      replyTo: c.email ? { name: c.fullName, address: c.email } : undefined,
      subject: `New countertop specification ${row.reference} — ${c.fullName}${c.city ? ` (${c.city})` : ''}`,
      text: renderEmailText(record, sections, links) + filesNote,
      html: renderEmailHtml(record, sections, links),
      attachments,
    });
    store.setDelivery(row.id, 'email', 'sent', null);
  }

  async function sendWebhook(row: SubmissionRow, record: SubmissionRecord): Promise<void> {
    if (!config.webhook) {
      store.setDelivery(row.id, 'webhook', 'not_configured', null);
      return;
    }
    const body = JSON.stringify({
      event: 'submission.created',
      reference: row.reference,
      submittedAt: row.created_at,
      adminUrl: adminLink(config, row.reference) ?? null,
      submission: record,
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'User-Agent': 'Artizia-Countertop-Studio/1.0',
      'X-Artizia-Event': 'submission.created',
    };
    if (config.webhook.secret) {
      headers['X-Artizia-Signature'] = `sha256=${crypto.createHmac('sha256', config.webhook.secret).update(body).digest('hex')}`;
    }
    const res = await fetch(config.webhook.url, { method: 'POST', headers, body, signal: AbortSignal.timeout(15000), redirect: 'follow' });
    const text = await res.text().catch(() => '');
    if (!res.ok) throw new Error(`Webhook responded ${res.status}: ${text.slice(0, 300)}`);
    // Google Apps Script always answers 200; it reports errors in the JSON body.
    if (/"ok"\s*:\s*false/.test(text)) throw new Error(`Webhook reported an error: ${text.slice(0, 300)}`);
    store.setDelivery(row.id, 'webhook', 'sent', null);
  }

  return {
    async deliver(submissionId: number) {
      const row = store.getById(submissionId);
      if (!row) return;
      const record = JSON.parse(row.record_json) as SubmissionRecord;
      await Promise.all([
        sendEmail(row, record).catch((err: Error) => {
          store.setDelivery(row.id, 'email', 'failed', err.message.slice(0, 1000));
          log(`[notify] Email for ${row.reference} FAILED: ${err.message}`);
        }),
        sendWebhook(row, record).catch((err: Error) => {
          store.setDelivery(row.id, 'webhook', 'failed', err.message.slice(0, 1000));
          log(`[notify] Webhook for ${row.reference} FAILED: ${err.message}`);
        }),
      ]);
      const after = store.getById(submissionId)!;
      log(`[notify] ${row.reference}: email=${after.email_status}, webhook=${after.webhook_status}`);
    },
  };
}
