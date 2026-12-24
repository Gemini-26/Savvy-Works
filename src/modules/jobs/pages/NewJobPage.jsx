import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import { createJob, emailCustomerJobBooked } from '../services/jobService'
import { supabase } from '../../../lib/supabase'
import { CUSTOMER_TYPE_LABELS as BASE_CUSTOMER_TYPES } from '../../../shared/constants/customerTypes'
import { normalizePhone } from '../../../shared/utils/phone'
import CustomerPicker from '../../../shared/components/CustomerPicker'
import { CURRENCIES, DEFAULT_CURRENCY } from '../../../shared/constants/currencies'
import { COUNTRIES, DEFAULT_COUNTRY } from '../../../shared/constants/countries'
import { GAUTENG_REGIONS, SA_PROVINCES } from '../../../shared/constants/regions'
import { BLANK_SITE_LOCATION } from '../../../shared/utils/siteLocation'
import SiteLocationPicker from '../components/SiteLocationPicker'
import SiteAddressInput from '../components/SiteAddressInput'
import { getSettings } from '../../settings/settingsStore'
import { jobTypes } from '../../../shared/constants/settingsLists'
import { useProfiles } from '../../../shared/hooks/useProfiles'
import Avatar from '../../../shared/components/Avatar'
import { createAppointment } from '../../planner/services/appointmentService'
import EmailsInput from '../../../shared/components/EmailsInput'

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent']
const STATUSES    = ['Active', 'Inactive']

function generateJobRef() {
  const year = new Date().getFullYear()
  const rand = Math.floor(Math.random() * 90000) + 10000
  return `JB-${year}-${rand}`
}

function today() {
  return new Date().toISOString().split('T')[0]
}

function addDays(dateStr, n) {
  const d = new Date(dateStr)
  d.setDate(d.getDate() + n)
  return d.toISOString().split('T')[0]
}

// `scheduled_for` is a timestamptz column — a bare "YYYY-MM-DDTHH:mm" string
// (no offset) gets interpreted by Postgres as UTC, shifting local (SAST) times
// forward by 2 hours. Parse as local time, then serialize with the offset baked in.
function localDateTimeToISO(value) {
  if (!value) return null
  const [datePart, timePart] = value.split('T')
  const [y, m, d]  = datePart.split('-').map(Number)
  const [hh, mm]   = timePart.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).toISOString()
}

function pad(n) { return String(n).padStart(2, '0') }

// "HH:mm" an hour after the given one, kept on the same day.
function hourLater(time) {
  const [hh, mm] = time.split(':').map(Number)
  return `${pad(Math.min(hh + 1, 23))}:${pad(hh >= 23 ? 59 : mm)}`
}

function Field({ label, required, children, span }) {
  return (
    <div className={span ? 'col-span-2' : ''}>
      <label className="block text-xs font-medium text-gray-500 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  )
}

const inputCls     = 'w-full px-3 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'
const readonlyCls  = 'w-full px-3 py-2 text-sm rounded border border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed'
const disabledCls  = 'w-full px-3 py-2 text-sm rounded border border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'

function PhoneInput({ value, onChange, placeholder, readOnly }) {
  const parts = value.includes('-') ? value.split(/-(.+)/) : ['+27', value]
  const code  = parts[0]
  const num   = parts[1] ?? ''

  if (readOnly) {
    return (
      <div className="flex gap-1">
        <span className="px-2 py-2 text-sm rounded border border-gray-200 bg-gray-50 text-gray-500">{code}</span>
        <span className="flex items-center text-gray-400 text-sm">-</span>
        <input readOnly value={num} className={readonlyCls + ' flex-1'} />
      </div>
    )
  }

  return (
    <div className="flex gap-1">
      <select
        value={code}
        onChange={e => onChange(`${e.target.value}-${num}`)}
        className="px-2 py-2 text-sm rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
      >
        <option>+27</option>
        <option>+263</option>
        <option>+267</option>
        <option>+264</option>
      </select>
      <span className="flex items-center text-gray-400 text-sm">-</span>
      <input
        type="tel"
        value={num}
        onChange={e => onChange(`${code}-${e.target.value}`)}
        placeholder={placeholder}
        className={inputCls + ' flex-1'}
      />
    </div>
  )
}

const BLANK_SITE = {
  site_company:       '',
  site_contact_name:  '',
  site_contact_email: '',
  site_telephone:     '+27-',
  site_mobile:        '+27-',
  site_address:       '',
  site_city:          '',
  site_county:        '',
  site_postcode:      '',
  site_country:       DEFAULT_COUNTRY,
  site_notes:         '',
  ...BLANK_SITE_LOCATION,
}

export default function NewJobPage() {
  const navigate = useNavigate()
  // Set when opened by right-clicking the Time Planner: { techId, date, start, end }.
  // The visit is filled in from it, and Save / Back return to that day.
  const planner = useLocation().state?.planner || null
  const leave = notice => planner
    ? navigate('/planner/time', { state: { date: planner.date, notice } })
    : navigate('/jobs/active', { state: notice ? { notice } : undefined })
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState(null)
  const [contacts,  setContacts]  = useState([])
  const [syncSite,  setSyncSite]  = useState(true)
  // The last suggestion picked in the site Address box (see SiteAddressInput).
  const [picked, setPicked] = useState(null)

  const BLANK_NEW_CUSTOMER = {
    customer_name: '', contact_name: '', customer_type: '',
    email: '', telephone: '', mobile: '', fax: '', website: '',
    payment_terms: '30 days', currency: DEFAULT_CURRENCY,
    credit_limit: '0.00', discount: '0.00', vat_no: '', status: 'Active',
    region: '', address: '', city: '', county: '', postcode: '',
    country: DEFAULT_COUNTRY, site_notes: '', sage_ref: '', notes: '',
  }

  const [showAddCustomer, setShowAddCustomer] = useState(false)
  const [newCustomer,     setNewCustomer]     = useState(BLANK_NEW_CUSTOMER)
  const [savingCustomer,  setSavingCustomer]  = useState(false)
  const [customerError,   setCustomerError]   = useState(null)
  const [customerTypes,   setCustomerTypes]   = useState(BASE_CUSTOMER_TYPES)
  const [regions,         setRegions]         = useState(GAUTENG_REGIONS)

  const startDate = planner?.date || today()

  // Appoint technicians straight from this form: ticking anyone books a visit
  // (an appointment) for them as soon as the job is saved, the same as the
  // job page's "New Appointment" would afterwards.
  const { profiles } = useProfiles()
  const technicians = profiles.filter(p => (p.division || 'plumbing') === 'plumbing')
  const [appt, setAppt] = useState({
    technician_ids: planner?.techId ? [planner.techId] : [],
    date:           startDate,
    start_time:     planner?.start || '08:00',
    end_time:       planner?.end || '09:00',
    notes:          '',
  })
  // Once the visit's own date/time is changed by hand, "Scheduled For" stops
  // steering it.
  const [apptTimeTouched, setApptTimeTouched] = useState(false)

  function setApptField(field, value) {
    if (field === 'date' || field === 'start_time' || field === 'end_time') setApptTimeTouched(true)
    setAppt(prev => {
      const next = { ...prev, [field]: value }
      // Moving the start past the end drags the end along, an hour later.
      if (field === 'start_time' && value && next.end_time <= value) next.end_time = hourLater(value)
      return next
    })
  }

  function toggleTech(id) {
    setAppt(prev => ({
      ...prev,
      technician_ids: prev.technician_ids.includes(id)
        ? prev.technician_ids.filter(t => t !== id)
        : [...prev.technician_ids, id],
    }))
  }

  const [form, setForm] = useState({
    job_ref:          generateJobRef(),
    status:           'New',
    job_type:         'New Job',
    priority:         'Medium',
    customer_ref:     '',
    customer_job_ref: '',
    po_ref:           '',
    alert_by_email:   false,
    sms_alert:        false,
    start_date:       startDate,
    complete_by:      addDays(startDate, getSettings().jobs.completeByDays),
    scheduled_for:    planner ? `${planner.date}T${planner.start}` : '',
    title:            '',
    description:      '',
    notes:            '',
    customer_id:       '',
    customer_type:     '',
    customer_company:  '',
    contact_name:      '',
    contact_email:     '',
    contact_telephone: '+27-',
    contact_mobile:    '+27-',
    customer_address:  '',
    customer_city:     '',
    customer_county:   '',
    customer_postcode: '',
    customer_country:  DEFAULT_COUNTRY,
    ...BLANK_SITE,
    ...BLANK_SITE_LOCATION,
  })

  function set(field, value) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  // The visit follows the job's "Scheduled For" until it's edited by hand.
  useEffect(() => {
    if (apptTimeTouched || !form.scheduled_for) return
    const [date, time] = form.scheduled_for.split('T')
    if (!date || !time) return
    setAppt(prev => ({ ...prev, date, start_time: time.slice(0, 5), end_time: hourLater(time.slice(0, 5)) }))
  }, [form.scheduled_for, apptTimeTouched])

  // Mirror customer fields into site fields whenever syncSite is on
  useEffect(() => {
    if (!syncSite) return
    setForm(prev => ({
      ...prev,
      site_company:        prev.customer_company,
      site_contact_name:   prev.contact_name,
      site_contact_email:  prev.contact_email,
      site_telephone:      prev.contact_telephone,
      site_mobile:         prev.contact_mobile,
      site_address:        prev.customer_address,
      site_city:           prev.customer_city,
      site_county:         prev.customer_county,
      site_postcode:       prev.customer_postcode,
      site_country:        prev.customer_country,
    }))
  }, [
    syncSite,
    form.customer_company, form.contact_name, form.contact_email, form.contact_telephone, form.contact_mobile,
    form.customer_address, form.customer_city, form.customer_county, form.customer_postcode, form.customer_country,
  ])

  function handleClearSite() {
    setSyncSite(false)
    setForm(prev => ({ ...prev, ...BLANK_SITE, ...BLANK_SITE_LOCATION }))
  }

  function handleEditSite() {
    // Unlock the site fields for independent editing without wiping current values
    setSyncSite(false)
  }

  function handleSameAsCustomer() {
    setSyncSite(true)
  }

  function setNC(field, value) {
    setNewCustomer(prev => ({ ...prev, [field]: value }))
  }

  async function handleAddCustomer(e) {
    e.preventDefault()
    setSavingCustomer(true)
    setCustomerError(null)
    try {
      const { data: created, error } = await supabase
        .from('customers')
        .insert([{
          customer_name: newCustomer.customer_name,
          contact_name:  newCustomer.contact_name,
          email:         newCustomer.email     || null,
          telephone:     normalizePhone(newCustomer.telephone) || null,
          mobile:        normalizePhone(newCustomer.mobile)    || null,
          fax:           newCustomer.fax       || null,
          website:       newCustomer.website   || null,
          customer_type: newCustomer.customer_type || null,
          payment_terms: newCustomer.payment_terms || null,
          currency:      newCustomer.currency  || null,
          credit_limit:  newCustomer.credit_limit || 0,
          discount:      newCustomer.discount  || 0,
          vat_no:        newCustomer.vat_no    || null,
          status:        newCustomer.status.toLowerCase(),
          region:        newCustomer.region    || null,
          address:       newCustomer.address   || null,
          city:          newCustomer.city      || null,
          county:        newCustomer.county    || null,
          postcode:      newCustomer.postcode  || null,
          country:       newCustomer.country   || null,
          site_notes:    newCustomer.site_notes || null,
          sage_ref:      newCustomer.sage_ref  || null,
          notes:         newCustomer.notes     || null,
        }])
        .select('id')
      if (error) throw error
      // Selecting it runs the customer-load effect, which fills the company
      // and contact fields from what was just saved.
      if (created?.[0]) set('customer_id', created[0].id)
      setShowAddCustomer(false)
      setNewCustomer(BLANK_NEW_CUSTOMER)
    } catch (err) {
      setCustomerError(err.message || 'Failed to add customer')
    } finally {
      setSavingCustomer(false)
    }
  }

  // Load the chosen customer. Two different names come off it:
  //   customer_name → the company (goes to site "Company")
  //   contact_name  → the person   (goes to "Contact Name" here and on site)
  // Many customers have no contact_name saved, so fall back to their first
  // saved contact person, else leave it blank — never the company name.
  useEffect(() => {
    if (!form.customer_id) {
      setContacts([])
      setForm(prev => ({ ...prev, customer_company: '' }))
      return
    }

    let stale = false
    Promise.all([
      supabase
        .from('customers')
        .select('customer_name, contact_name, email, telephone, mobile, customer_type, address, city, county, postcode, country')
        .eq('id', form.customer_id)
        .maybeSingle(),
      supabase
        .from('customer_contacts')
        .select('id, first_name, last_name, email, telephone, mobile')
        .eq('customer_id', form.customer_id),
    ]).then(([{ data }, { data: contactList }]) => {
      // Switching customer quickly must not let the older reply win.
      if (stale || !data) return
      setContacts(contactList || [])

      const firstContact = !data.contact_name?.trim() ? (contactList || [])[0] : null
      const phone = v => normalizePhone(v) || '+27-'
      setForm(prev => ({
        ...prev,
        customer_company:  data.customer_name ?? '',
        contact_name:      data.contact_name?.trim()
                             || [firstContact?.first_name, firstContact?.last_name].filter(Boolean).join(' '),
        contact_email:     data.email     || firstContact?.email     || '',
        contact_telephone: phone(data.telephone || firstContact?.telephone),
        contact_mobile:    phone(data.mobile    || firstContact?.mobile),
        customer_type:     data.customer_type ?? '',
        customer_address:  data.address   ?? '',
        customer_city:     data.city      ?? '',
        customer_county:   data.county    ?? '',
        customer_postcode: data.postcode  ?? '',
        customer_country:  data.country   ?? DEFAULT_COUNTRY,
      }))
    })

    return () => { stale = true }
  }, [form.customer_id])

  function handleContactSelect(e) {
    const c = contacts.find(x => x.id === e.target.value)
    if (!c) return
    setForm(prev => ({
      ...prev,
      contact_name:      [c.first_name, c.last_name].filter(Boolean).join(' '),
      contact_email:     c.email     ?? '',
      contact_telephone: normalizePhone(c.telephone) || '+27-',
      contact_mobile:    normalizePhone(c.mobile)    || '+27-',
    }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)

    const appointing = appt.technician_ids.length > 0
    let visitStart = null
    let visitEnd   = null
    if (appointing) {
      if (!appt.date || !appt.start_time || !appt.end_time) {
        setError('Pick the visit date, start time and end time for the technician appointment.')
        return
      }
      visitStart = localDateTimeToISO(`${appt.date}T${appt.start_time}`)
      visitEnd   = localDateTimeToISO(`${appt.date}T${appt.end_time}`)
      if (new Date(visitEnd) <= new Date(visitStart)) {
        setError('The appointment end time must be after its start time.')
        return
      }
    }

    setSaving(true)
    try {
      // customer_company/address/city/county/postcode/country only exist on
      // the customers table — the jobs table only has site_* columns.
      const { customer_company, customer_address, customer_city, customer_county, customer_postcode, customer_country, ...jobForm } = form
      const created = await createJob({
        ...jobForm,
        status:        form.status.toLowerCase().replace(/ /g, '_'),
        priority:      form.priority.toLowerCase(),
        customer_id:   form.customer_id || null,
        quote_id:      null,
        assigned_to:   null,
        // A job booked straight onto a visit is scheduled for that visit.
        scheduled_for: localDateTimeToISO(form.scheduled_for) || visitStart,
        contact_telephone: normalizePhone(form.contact_telephone) || null,
        contact_mobile:    normalizePhone(form.contact_mobile)    || null,
        site_telephone:    normalizePhone(form.site_telephone)    || null,
        site_mobile:       normalizePhone(form.site_mobile)       || null,
        start_date:    form.start_date    || null,
        complete_by:   form.complete_by   || null,
      })

      // The job is saved by now, so an email problem must not look like a failed
      // save (and must not leave Save clickable — that would create a duplicate).
      // Carry the outcome to the list instead, where it's shown as a notice.
      const notes = []
      let failed = false
      if (appointing && created?.id) {
        try {
          await createAppointment({
            job_id:          created.id,
            scheduled_start: visitStart,
            scheduled_end:   visitEnd,
            status:          'not_dispatched',
            notes:           appt.notes.trim(),
          }, appt.technician_ids)
          const names = technicians.filter(p => appt.technician_ids.includes(p.id)).map(p => p.full_name)
          notes.push(`Appointed ${names.join(', ')}.`)
        } catch (apptErr) {
          failed = true
          notes.push(`The technician appointment was not booked: ${apptErr.message || 'unknown error'}. Open the job and add it from Appointments.`)
        }
      }

      if (form.alert_by_email && created?.id) {
        try {
          const result = await emailCustomerJobBooked(created.id)
          if (result?.sent_to) notes.push(`${result.sent_to} has been emailed.`)
        } catch (mailErr) {
          failed = true
          notes.push(`The customer was not emailed: ${mailErr.message || 'unknown error'}`)
        }
      }
      const notice = notes.length
        ? { kind: failed ? 'warning' : 'success', text: `Job saved. ${notes.join(' ')}` }
        : null
      leave(notice || (planner ? { kind: 'success', text: 'Job saved.' } : null))
    } catch (err) {
      setError(err.message || 'Failed to save job')
      setSaving(false)
    }
  }

  return (
    <PageContainer>

      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold text-gray-900">New Job</h1>
        <div className="flex gap-2">
          <button
            type="submit"
            form="new-job-form"
            disabled={saving}
            className="flex items-center gap-2 bg-blue-600 text-white px-5 py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
          >
            💾 {saving ? 'Saving…' : 'Save'}
          </button>
          <button
            type="button"
            onClick={() => leave()}
            className="flex items-center gap-2 bg-blue-500 text-white px-5 py-2 rounded text-sm font-semibold hover:bg-blue-600"
          >
            ← Back
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded mb-4">
          {error}
        </div>
      )}

      <form id="new-job-form" onSubmit={handleSubmit}>
        <div className="grid grid-cols-3 gap-6">

          {/* ── Column 1: Customer Details ───────────────────────────────── */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2">
              Customer Details
            </h2>

            <div className="grid grid-cols-2 gap-3">

              <Field label="Customer" required span>
                <div className="flex gap-2">
                  <CustomerPicker required value={form.customer_id}
                    onChange={id => set('customer_id', id)} className={inputCls} />
                  <button type="button" onClick={() => setShowAddCustomer(true)}
                    title="Add new customer"
                    className="flex-none w-9 h-9 flex items-center justify-center rounded border border-blue-400 bg-blue-50 text-blue-600 hover:bg-blue-100 text-lg font-bold transition-colors">
                    +
                  </button>
                </div>
              </Field>

              <Field label="Contact" span>
                <select disabled={!form.customer_id} onChange={handleContactSelect}
                  defaultValue="" className={form.customer_id ? inputCls : disabledCls}>
                  <option value="">{form.customer_id ? 'Select Contact' : 'Select Customer First'}</option>
                  {contacts.map(c => (
                    <option key={c.id} value={c.id}>
                      {[c.first_name, c.last_name].filter(Boolean).join(' ')}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Type" span>
                <div className="flex gap-1">
                  <select value={form.customer_type} onChange={e => set('customer_type', e.target.value)} className={inputCls + ' flex-1'}>
                    <option value="">— Select Type —</option>
                    {customerTypes.map(t => (
                      <option key={t} value={t.toLowerCase()}>{t}</option>
                    ))}
                  </select>
                  <button type="button" title="Add new type" onClick={() => {
                    const value = window.prompt('New customer type name:')
                    if (!value || !value.trim()) return
                    const trimmed = value.trim()
                    setCustomerTypes(prev => prev.includes(trimmed) ? prev : [...prev, trimmed])
                    set('customer_type', trimmed.toLowerCase())
                  }}
                    className="flex-none w-9 h-9 flex items-center justify-center rounded border border-blue-400 bg-blue-50 text-blue-600 hover:bg-blue-100 text-lg font-bold transition-colors">
                    +
                  </button>
                </div>
              </Field>

              <Field label="Contact Name" required span>
                <input required value={form.contact_name}
                  onChange={e => set('contact_name', e.target.value)}
                  placeholder="Contact person's full name" className={inputCls} />
              </Field>

              <Field label="Email" span>
                <EmailsInput value={form.contact_email}
                  onChange={v => set('contact_email', v)} className={inputCls} />
              </Field>

              <Field label="Telephone" span>
                <PhoneInput value={form.contact_telephone}
                  onChange={v => set('contact_telephone', v)} placeholder="Telephone" />
              </Field>

              <Field label="Mobile" span>
                <PhoneInput value={form.contact_mobile}
                  onChange={v => set('contact_mobile', v)} placeholder="Mobile No." />
              </Field>

              <Field label="Address" span>
                <textarea rows={3} value={form.customer_address}
                  onChange={e => set('customer_address', e.target.value)}
                  placeholder="Address" className={inputCls + ' resize-none'} />
              </Field>

              <Field label="City">
                <input value={form.customer_city} onChange={e => set('customer_city', e.target.value)}
                  placeholder="City" className={inputCls} />
              </Field>

              <Field label="Province">
                <select value={form.customer_county} onChange={e => set('customer_county', e.target.value)} className={inputCls}>
                  <option value="">— Select Province —</option>
                  {SA_PROVINCES.map(p => <option key={p}>{p}</option>)}
                </select>
              </Field>

              <Field label="Postcode" span>
                <input value={form.customer_postcode} onChange={e => set('customer_postcode', e.target.value)}
                  placeholder="Postcode" className={inputCls} />
              </Field>

              <Field label="Country" span>
                <select value={form.customer_country} onChange={e => set('customer_country', e.target.value)} className={inputCls}>
                  {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </Field>

            </div>
          </div>

          {/* ── Column 2: Site Details ───────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">

            {/* Header with sync toggle buttons */}
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider">
                Site Details
              </h2>
              <div className="flex gap-1.5">
                {syncSite ? (
                  <>
                    <button type="button" onClick={handleEditSite}
                      className="text-xs font-medium text-blue-500 hover:text-blue-700 border border-blue-200 hover:border-blue-400 px-3 py-1 rounded transition-colors">
                      Edit
                    </button>
                    <button type="button" onClick={handleClearSite}
                      className="text-xs font-medium text-red-500 hover:text-red-700 border border-red-200 hover:border-red-400 px-3 py-1 rounded transition-colors">
                      Clear
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={handleClearSite}
                      className="text-xs font-medium text-red-500 hover:text-red-700 border border-red-200 hover:border-red-400 px-3 py-1 rounded transition-colors">
                      Clear
                    </button>
                    <button type="button" onClick={handleSameAsCustomer}
                      className="text-xs font-medium text-blue-500 hover:text-blue-700 border border-blue-200 hover:border-blue-400 px-3 py-1 rounded transition-colors">
                      Same as Customer
                    </button>
                  </>
                )}
              </div>
            </div>

            {syncSite && (
              <p className="text-xs text-gray-400 -mt-2">
                Showing customer details — click <span className="text-blue-500 font-medium">Edit</span> to edit them independently, or <span className="text-red-500 font-medium">Clear</span> to enter a different site.
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">

              <Field label="Company" span>
                <input value={form.site_company} onChange={e => set('site_company', e.target.value)}
                  placeholder="Site Company Name" readOnly={syncSite}
                  className={syncSite ? readonlyCls : inputCls} />
              </Field>

              <Field label="Contact Name" span>
                <input value={form.site_contact_name} onChange={e => set('site_contact_name', e.target.value)}
                  placeholder="Site Contact Name" readOnly={syncSite}
                  className={syncSite ? readonlyCls : inputCls} />
              </Field>

              <Field label="Email" span>
                <EmailsInput value={form.site_contact_email}
                  onChange={v => set('site_contact_email', v)}
                  placeholder="Site Email(s), separated by a comma" readOnly={syncSite}
                  className={syncSite ? readonlyCls : inputCls} />
              </Field>

              <Field label="Telephone" span>
                <PhoneInput value={form.site_telephone}
                  onChange={v => set('site_telephone', v)}
                  placeholder="Site Telephone" readOnly={syncSite} />
              </Field>

              <Field label="Mobile" span>
                <PhoneInput value={form.site_mobile}
                  onChange={v => set('site_mobile', v)}
                  placeholder="Site Mobile for WhatsApp alert" readOnly={syncSite} />
              </Field>

              <Field label="Address" span>
                <SiteAddressInput
                  value={form}
                  onChange={patch => setForm(prev => ({ ...prev, ...patch }))}
                  onPicked={setPicked}
                  placeholder="Start typing the site address…" readOnly={syncSite}
                  className={(syncSite ? readonlyCls : inputCls) + ' resize-none'} />
              </Field>

              <Field label="City">
                <input value={form.site_city} onChange={e => set('site_city', e.target.value)}
                  placeholder="Site City" readOnly={syncSite}
                  className={syncSite ? readonlyCls : inputCls} />
              </Field>

              <Field label="Province">
                {syncSite ? (
                  <input readOnly value={form.site_county} className={readonlyCls} />
                ) : (
                  <select value={form.site_county} onChange={e => set('site_county', e.target.value)} className={inputCls}>
                    <option value="">— Select Province —</option>
                    {SA_PROVINCES.map(p => <option key={p}>{p}</option>)}
                  </select>
                )}
              </Field>

              <Field label="Postcode" span>
                <input value={form.site_postcode} onChange={e => set('site_postcode', e.target.value)}
                  placeholder="Site Postcode" readOnly={syncSite}
                  className={syncSite ? readonlyCls : inputCls} />
              </Field>

              <Field label="Country" span>
                {syncSite ? (
                  <input readOnly value={form.site_country} className={readonlyCls} />
                ) : (
                  <select value={form.site_country} onChange={e => set('site_country', e.target.value)} className={inputCls}>
                    {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                )}
              </Field>

              <Field label="Map Location" span>
                <SiteLocationPicker
                  value={form}
                  onChange={patch => setForm(prev => ({ ...prev, ...patch }))}
                  picked={picked}
                />
              </Field>

              <Field label="Notes" span>
                <textarea rows={3} value={form.site_notes}
                  onChange={e => set('site_notes', e.target.value)}
                  placeholder="Site Notes" className={inputCls + ' resize-none'} />
              </Field>

            </div>
          </div>

          {/* ── Column 3: Job Details ────────────────────────────────────── */}
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            <h2 className="text-sm font-bold text-blue-600 uppercase tracking-wider border-b border-gray-100 pb-2">
              Job Details
            </h2>

            <div className="grid grid-cols-2 gap-3">

              <Field label="Job Ref" span>
                <input readOnly value={form.job_ref}
                  className="w-full px-3 py-2 text-sm rounded border border-gray-200 bg-gray-50 text-gray-500 cursor-not-allowed" />
              </Field>

              <Field label="Customer Ref" span>
                <input value={form.customer_ref} onChange={e => set('customer_ref', e.target.value)}
                  placeholder="Customer Ref, if any" className={inputCls} />
              </Field>

              <Field label="Customer Job Ref" span>
                <input value={form.customer_job_ref} onChange={e => set('customer_job_ref', e.target.value)}
                  placeholder="Customer Job Ref, if any" className={inputCls} />
              </Field>

              <Field label="Purchase Order Ref" span>
                <input value={form.po_ref} onChange={e => set('po_ref', e.target.value)}
                  placeholder="Purchase Order Ref, if any" className={inputCls} />
              </Field>

              <Field label="Job Type" required span>
                <select required value={form.job_type} onChange={e => set('job_type', e.target.value)} className={inputCls}>
                  {jobTypes().map(t => <option key={t}>{t}</option>)}
                </select>
              </Field>

              <Field label="Priority" span>
                <select value={form.priority} onChange={e => set('priority', e.target.value)} className={inputCls}>
                  {PRIORITIES.map(p => <option key={p}>{p}</option>)}
                </select>
              </Field>

              <Field label="Alert Customer" span>
                <label className="flex items-center gap-2 text-sm text-gray-700 mt-1">
                  <input type="checkbox" checked={form.alert_by_email}
                    onChange={e => set('alert_by_email', e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 text-blue-600" />
                  By Email
                </label>
              </Field>

              <Field label="On Route WhatsApp Alert" span>
                <div className="flex items-center gap-4 mt-1 text-sm text-gray-700">
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="sms_alert" checked={form.sms_alert}
                      onChange={() => set('sms_alert', true)} /> Yes
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" name="sms_alert" checked={!form.sms_alert}
                      onChange={() => set('sms_alert', false)} /> No
                  </label>
                </div>
              </Field>

              <Field label="Start Date" required>
                <input required type="date" value={form.start_date}
                  onChange={e => set('start_date', e.target.value)} className={inputCls} />
              </Field>

              <Field label="Complete By" required>
                <input required type="date" value={form.complete_by}
                  onChange={e => set('complete_by', e.target.value)} className={inputCls} />
              </Field>

              <Field label="Scheduled For" span>
                <input type="datetime-local" value={form.scheduled_for}
                  onChange={e => set('scheduled_for', e.target.value)} className={inputCls} />
              </Field>

              <div className="col-span-2 border border-blue-100 bg-blue-50/40 rounded-lg p-3 space-y-3">
                <div>
                  <div className="text-xs font-bold text-blue-600 uppercase tracking-wider">Appoint Technician</div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Optional — tick who goes out and they get the visit as soon as the job is saved.
                  </p>
                </div>

                {technicians.length === 0 ? (
                  <p className="text-sm text-gray-400 italic">No active users found.</p>
                ) : (
                  <div className="border border-gray-200 bg-white rounded-lg divide-y divide-gray-100 max-h-44 overflow-y-auto">
                    {technicians.map(p => (
                      <label key={p.id} className="flex items-center gap-3 px-3 py-2 hover:bg-gray-50 cursor-pointer">
                        <input type="checkbox"
                          checked={appt.technician_ids.includes(p.id)}
                          onChange={() => toggleTech(p.id)}
                          className="w-4 h-4 rounded border-gray-300 text-blue-600" />
                        <Avatar name={p.full_name} color={p.color || '#3B82F6'} url={p.avatar_url} size={24} />
                        <div>
                          <div className="text-sm font-medium text-gray-800">{p.full_name}</div>
                          <div className="text-xs text-gray-400 capitalize">{p.role}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                )}

                {appt.technician_ids.length > 0 && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Visit Date" required span>
                      <input required type="date" value={appt.date}
                        onChange={e => setApptField('date', e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Start Time" required>
                      <input required type="time" value={appt.start_time}
                        onChange={e => setApptField('start_time', e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="End Time" required>
                      <input required type="time" value={appt.end_time}
                        onChange={e => setApptField('end_time', e.target.value)} className={inputCls} />
                    </Field>
                    <Field label="Appointment Notes" span>
                      <textarea rows={2} value={appt.notes}
                        onChange={e => setApptField('notes', e.target.value)}
                        placeholder="Optional notes for the technician…"
                        className={inputCls + ' resize-none'} />
                    </Field>
                  </div>
                )}
              </div>

              <Field label="Title / Summary" span>
                <input value={form.title} onChange={e => set('title', e.target.value)}
                  placeholder="Brief job summary" className={inputCls} />
              </Field>

              <Field label="Description" span>
                <textarea rows={3} value={form.description} onChange={e => set('description', e.target.value)}
                  placeholder="Detailed description of work required…"
                  className={inputCls + ' resize-none'} />
              </Field>

              <Field label="Internal Notes" span>
                <textarea rows={3} value={form.notes} onChange={e => set('notes', e.target.value)}
                  placeholder="Internal notes (not shown to customer)…"
                  className={inputCls + ' resize-none'} />
              </Field>

            </div>
          </div>

        </div>
      </form>
      {/* ── Add Customer Modal ─────────────────────────────────────────── */}
      {showAddCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6">

            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-bold text-gray-900">Add New Customer</h3>
              <button type="button" onClick={() => setShowAddCustomer(false)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>

            {customerError && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded mb-4">
                {customerError}
              </div>
            )}

            <form id="add-customer-form" onSubmit={handleAddCustomer} className="grid grid-cols-2 gap-x-6 gap-y-4">

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Customer Name <span className="text-red-500">*</span>
                </label>
                <input required autoFocus value={newCustomer.customer_name}
                  onChange={e => setNC('customer_name', e.target.value)}
                  placeholder="Customer or company name"
                  className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">
                  Contact Name <span className="text-red-500">*</span>
                </label>
                <input required value={newCustomer.contact_name}
                  onChange={e => setNC('contact_name', e.target.value)}
                  placeholder="Contact name" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Customer Type</label>
                <div className="flex gap-1">
                  <select value={newCustomer.customer_type} onChange={e => setNC('customer_type', e.target.value)} className={inputCls}>
                    <option value="">— Select Type —</option>
                    {customerTypes.map(t => (
                      <option key={t} value={t.toLowerCase()}>{t}</option>
                    ))}
                  </select>
                  <button type="button" title="Add new type" onClick={() => {
                    const value = window.prompt('New customer type name:')
                    if (!value || !value.trim()) return
                    const trimmed = value.trim()
                    setCustomerTypes(prev => prev.includes(trimmed) ? prev : [...prev, trimmed])
                    setNC('customer_type', trimmed.toLowerCase())
                  }}
                    className="flex-none w-9 h-9 flex items-center justify-center rounded border border-blue-400 bg-blue-50 text-blue-600 hover:bg-blue-100 text-lg font-bold transition-colors">
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Status</label>
                <select value={newCustomer.status} onChange={e => setNC('status', e.target.value)} className={inputCls}>
                  {STATUSES.map(s => <option key={s}>{s}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Email</label>
                <EmailsInput value={newCustomer.email}
                  onChange={v => setNC('email', v)}
                  placeholder="Email address(es), separated by a comma" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Website</label>
                <input type="url" value={newCustomer.website}
                  onChange={e => setNC('website', e.target.value)}
                  placeholder="Website" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Telephone</label>
                <input type="tel" value={newCustomer.telephone}
                  onChange={e => setNC('telephone', e.target.value)}
                  placeholder="Telephone" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Mobile</label>
                <input type="tel" value={newCustomer.mobile}
                  onChange={e => setNC('mobile', e.target.value)}
                  placeholder="Mobile" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Fax</label>
                <input value={newCustomer.fax}
                  onChange={e => setNC('fax', e.target.value)}
                  placeholder="Fax" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Payment Terms</label>
                <select value={newCustomer.payment_terms} onChange={e => setNC('payment_terms', e.target.value)} className={inputCls}>
                  {['Immediate', '7 days', '14 days', '30 days', '60 days'].map(p => <option key={p}>{p}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Currency</label>
                <select value={newCustomer.currency} onChange={e => setNC('currency', e.target.value)} className={inputCls}>
                  {CURRENCIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Credit Limit</label>
                <input type="number" min="0" step="0.01" value={newCustomer.credit_limit}
                  onChange={e => setNC('credit_limit', e.target.value)}
                  className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Discount</label>
                <input type="number" min="0" step="0.01" value={newCustomer.discount}
                  onChange={e => setNC('discount', e.target.value)}
                  className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">VAT / Tax No.</label>
                <input value={newCustomer.vat_no}
                  onChange={e => setNC('vat_no', e.target.value)}
                  placeholder="VAT / Tax No." className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Sage Ref.</label>
                <input value={newCustomer.sage_ref}
                  onChange={e => setNC('sage_ref', e.target.value)}
                  placeholder="Sage Reference" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Region</label>
                <div className="flex gap-1">
                  <select value={newCustomer.region} onChange={e => setNC('region', e.target.value)} className={inputCls}>
                    <option value="">None</option>
                    {regions.map(r => <option key={r}>{r}</option>)}
                  </select>
                  <button type="button" title="Add region" onClick={() => {
                    const value = window.prompt('New region name:')
                    if (!value || !value.trim()) return
                    const trimmed = value.trim()
                    setRegions(prev => prev.includes(trimmed) ? prev : [...prev, trimmed])
                    setNC('region', trimmed)
                  }}
                    className="flex-none w-9 h-9 flex items-center justify-center rounded border border-blue-400 bg-blue-50 text-blue-600 hover:bg-blue-100 text-lg font-bold transition-colors">
                    +
                  </button>
                </div>
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-500 mb-1">Address</label>
                <textarea rows={2} value={newCustomer.address}
                  onChange={e => setNC('address', e.target.value)}
                  placeholder="Address" className={`${inputCls} resize-none`} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">City</label>
                <input value={newCustomer.city}
                  onChange={e => setNC('city', e.target.value)}
                  placeholder="City" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Province</label>
                <select value={newCustomer.county} onChange={e => setNC('county', e.target.value)} className={inputCls}>
                  <option value="">— Select Province —</option>
                  {SA_PROVINCES.map(p => <option key={p}>{p}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Postcode</label>
                <input value={newCustomer.postcode}
                  onChange={e => setNC('postcode', e.target.value)}
                  placeholder="Postcode" className={inputCls} />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1">Country</label>
                <select value={newCustomer.country} onChange={e => setNC('country', e.target.value)} className={inputCls}>
                  {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-500 mb-1">Site Notes</label>
                <textarea rows={2} value={newCustomer.site_notes}
                  onChange={e => setNC('site_notes', e.target.value)}
                  placeholder="Site Notes" className={`${inputCls} resize-none`} />
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-medium text-gray-500 mb-1">Notes</label>
                <textarea rows={2} value={newCustomer.notes}
                  onChange={e => setNC('notes', e.target.value)}
                  placeholder="Notes" className={`${inputCls} resize-none`} />
              </div>

            </form>

            <div className="flex gap-3 pt-5">
              <button type="submit" form="add-customer-form" disabled={savingCustomer}
                className="flex-1 bg-blue-600 text-white py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
                {savingCustomer ? 'Saving…' : 'Add Customer'}
              </button>
              <button type="button" onClick={() => setShowAddCustomer(false)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </PageContainer>
  )
}
