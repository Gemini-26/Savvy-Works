// Branded customer emails about a job: "your job has been booked"
// (notify-customer-job) and "your technician is on the way"
// (notify-customer-status), inside the shared branded frame.

import { brandedEmail, detailsTable, esc, infoBox, lines, type CompanyBrand } from './emailLayout.ts'

export interface JobEmailJob {
  job_ref?: string | null
  title?: string | null
  job_type?: string | null
  site_address?: string | null
  site_city?: string | null
  site_postcode?: string | null
}

export function siteLine(job: JobEmailJob): string {
  return [job.site_address, job.site_city, job.site_postcode].filter(Boolean).join(', ')
}

const small = (html: string) => `<p style="margin:0;font-size:14px;line-height:1.6;color:#111827">${html}</p>`

export function buildJobBookedEmail({ job, customerName, when, company }: {
  job: JobEmailJob
  customerName: string
  when: string | null     // already formatted, e.g. "Tuesday, 2 December 2026 at 09:00"
  company: CompanyBrand
}): { subject: string; html: string } {
  const site = siteLine(job)
  const callUs = company.tel ? ` or call us on <strong>${esc(company.tel)}</strong>` : ''

  const html = brandedEmail({
    company,
    heading: 'JOB BOOKED',
    badge: { text: 'BOOKED', tone: 'blue' },
    greetingName: customerName,
    intro: `Thank you for choosing ${esc(company.name)}. Your job has been booked — here are the details.`,
    blocks: [
      detailsTable([
        job.job_ref && ['Job number', `<strong>${esc(job.job_ref)}</strong>`],
        job.title && ['Job', esc(job.title)],
        job.job_type && ['Type', esc(job.job_type)],
        when && ['When', esc(when), true],
        site && ['Site', esc(site)],
      ]),
      infoBox(company.brandColor, 'WHAT HAPPENS NEXT',
        small(`We'll let you know when your technician is on the way. Need to change the date or time? Reply to this email${callUs}${job.job_ref ? ` and quote job number <strong>${esc(job.job_ref)}</strong>` : ''}.`)),
    ],
  })

  return { subject: `Your job has been booked${job.job_ref ? ` — ${job.job_ref}` : ''}`, html }
}

export function buildOnRouteEmail({ job, customerName, technicians, company }: {
  job: JobEmailJob
  customerName: string
  technicians: string[]
  company: CompanyBrand
}): { subject: string; html: string } {
  const site = siteLine(job)
  const jobLabel = job.title || job.job_ref || 'your job'
  const who = technicians.length
    ? `<strong>${esc(technicians.join(' and '))}</strong> from ${esc(company.name)} ${technicians.length > 1 ? 'are' : 'is'}`
    : `Your ${esc(company.name)} technician is`

  const payment = company.banking
    ? infoBox(company.brandColor, 'PAYMENT ON COMPLETION',
        `${small('Our terms are cash on completion. If you pay by EFT, please send proof of payment before the technician leaves site.')}
         <p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#111827">${lines(company.banking)}</p>
         ${job.job_ref ? `<p style="margin:8px 0 0;font-size:13px;color:#6b7280">Reference: <strong style="color:#111827">${esc(job.job_ref)}</strong></p>` : ''}`)
    : ''

  const html = brandedEmail({
    company,
    heading: 'ON THE WAY',
    badge: { text: 'ON ROUTE', tone: 'green' },
    greetingName: customerName,
    intro: `${who} on the way to you now for ${esc(jobLabel)}.`,
    blocks: [
      detailsTable([
        technicians.length > 0 && [technicians.length > 1 ? 'Technicians' : 'Technician', `<strong>${esc(technicians.join(', '))}</strong>`],
        job.job_ref && ['Job number', esc(job.job_ref)],
        job.title && ['Job', esc(job.title)],
        site && ['Site', esc(site)],
      ]),
      infoBox(company.brandColor, 'BEFORE WE ARRIVE',
        small('Please make sure someone is on site to let the technician in and that the work area can be reached.')),
      payment,
    ],
  })

  return { subject: `Your technician is on the way${job.job_ref ? ` — ${job.job_ref}` : ''}`, html }
}
