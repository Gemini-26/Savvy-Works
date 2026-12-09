import { useState, useEffect, useRef, Fragment } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import PageContainer from '../../../shared/components/PageContainer.jsx'
import Avatar from '../../../shared/components/Avatar'
import { fetchJob, updateJob, deleteJob, fetchJobPhotos, uploadJobPhotos, deleteJobPhoto, fetchJobDocuments, uploadJobDocument, deleteJobDocument, confirmJobComplete, fetchJobItems, updateJobItems } from '../services/jobService'
import { useCustomers } from '../../../shared/hooks/useCustomers'
import { fetchAppointmentsForJob, clockInAssignment, clockOutAssignment } from '../../planner/services/appointmentService'
import { PENDING_RESPONSE_STATUSES, updateAppointmentStatus } from '../../technician/services/technicianService'
import AppointmentModal from '../../planner/components/AppointmentModal'
import CompleteJobModal from '../components/CompleteJobModal'
import EditClockTimesModal from '../components/EditClockTimesModal'
import { defaultRadiusM } from '../../../shared/utils/siteLocation'
import SiteLocationPicker from '../components/SiteLocationPicker'
import SiteAddressInput from '../components/SiteAddressInput'
import GeoCheckBadge from '../components/GeoCheckBadge'
import { lookupSite } from '../../../shared/utils/siteLookup'
import SelectTeamModal from '../../technician/components/SelectTeamModal'
import { setAssignmentTeamMembers } from '../../users/services/teamMembersService'
import PhotoPicker from '../../../shared/components/PhotoPicker'
import { PAUSED_STATUSES } from '../../../shared/constants/appointmentStatuses'
import { normalizePhone } from '../../../shared/utils/phone'
import { createInvoiceFromJob, findInvoiceForJob, syncInvoiceToMaterials } from '../../finance/services/invoiceService'
import { fetchJobActivity } from '../../../shared/services/activityService'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { formatDateTime } from '../../../shared/utils/formatDate'
import { formatHoursDuration } from '../../../shared/utils/shiftSummary'
import { useProfiles } from '../../../shared/hooks/useProfiles'
import { useItems } from '../../quotes/hooks/useItems'
import LineItemsEditor from '../../quotes/components/LineItemsEditor'
import { useEditRule } from '../../settings/editRules'
import EditLockedNote from '../../settings/components/EditLockedNote'
import { jobTypes } from '../../../shared/constants/settingsLists'
import EmailsInput from '../../../shared/components/EmailsInput'

// On-site duration for one clock-in window - "in progress" until clocked out.
function onSiteDuration(start, end) {
  if (!start) return null
  if (!end) return 'In progress'
  return formatHoursDuration(new Date(end) - new Date(start))
}

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent']
const STATUSES   = ['New', 'Assigned', 'Scheduled', 'In Progress', 'On Hold', 'Pending Confirmation', 'Completed', 'Invoiced', 'Cancelled']
const COUNTRIES  = ['South Africa', 'Zimbabwe', 'Botswana', 'Namibia', 'Lesotho', 'Eswatini', 'Mozambique']
const TABS       = ['Job Details', 'Materials', 'Appointments', 'Activity', 'Attachments', 'Sign-off']

const inputCls    = 'w-full px-3 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white'
const readonlyCls = 'w-full px-3 py-1.5 text-sm border border-gray-200 rounded bg-gray-50 text-gray-500 cursor-not-allowed'

const STATUS_COLORS = {
  new:         'bg-blue-100 text-blue-700',
  assigned:    'bg-purple-100 text-purple-700',
  scheduled:   'bg-indigo-100 text-indigo-700',
  in_progress: 'bg-yellow-100 text-yellow-700',
  on_hold:     'bg-gray-100 text-gray-600',
  pending_confirmation: 'bg-amber-100 text-amber-700',
  completed:   'bg-green-100 text-green-700',
  invoiced:    'bg-teal-100 text-teal-700',
  cancelled:   'bg-red-100 text-red-600',
}

const ACTIVITY_DOT_COLORS = {
  job_created:               'bg-blue-500',
  job_updated:                'bg-gray-400',
  customer_emailed:           'bg-green-500',
  customer_whatsapped:        'bg-green-500',
  technician_assigned:       'bg-indigo-500',
  technician_reassigned:      'bg-indigo-500',
  technician_accepted:        'bg-blue-500',
  technician_declined:        'bg-red-500',
  clocked_in:                 'bg-purple-500',
  clocked_out:                'bg-purple-500',
  clocked_in_flagged:         'bg-amber-500',
  clocked_out_flagged:        'bg-amber-500',
  location_flag_reviewed:     'bg-green-500',
  photo_uploaded:             'bg-teal-500',
  photo_deleted:              'bg-red-400',
  document_uploaded:          'bg-teal-500',
  document_deleted:           'bg-red-400',
  job_completed_by_technician: 'bg-amber-500',
  job_confirmed_complete:     'bg-green-500',
}

function Field({ label, required, children }) {
  return (
    <div className="flex items-start gap-3">
      <label className="w-36 shrink-0 pt-1.5 text-sm text-gray-700 text-right">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

function toDisplayStatus(raw) {
  if (!raw) return 'New'
  return raw.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

function toDbStatus(display) {
  return display.toLowerCase().replace(/ /g, '_')
}

function toDisplayPriority(raw) {
  if (!raw) return 'Medium'
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

function formatFileSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDateInput(val) {
  if (!val) return ''
  return val.split('T')[0]
}

export default function JobDetailPage() {
  const { id }   = useParams()
  const navigate = useNavigate()

  const { customers } = useCustomers()
  const { profile: currentProfile, isAdmin } = useCurrentUser()
  const { items: catalogue, reload: reloadCatalogue } = useItems()
  const { profiles } = useProfiles()

  const [editing,       setEditing]       = useState(false)
  // The last suggestion picked in the site Address box (see SiteAddressInput).
  const [picked,        setPicked]        = useState(null)
  const [loading,       setLoading]       = useState(true)
  const [saving,        setSaving]        = useState(false)
  const [deleting,      setDeleting]      = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error,         setError]         = useState(null)
  const [activeTab,     setActiveTab]     = useState('Job Details')
  const [form,          setForm]          = useState(null)
  const editRule = useEditRule('jobs', form ? toDbStatus(form.status) : null)
  const [appointments,  setAppointments]  = useState([])
  const [apptLoading,   setApptLoading]   = useState(false)
  const [apptModal,     setApptModal]     = useState(false)
  const [editingAppt,   setEditingAppt]   = useState(null)
  const [editingClock,  setEditingClock]  = useState(null)
  const [editingTeam,   setEditingTeam]   = useState(null)
  const [teamBusy,      setTeamBusy]      = useState(false)
  const [completeModal, setCompleteModal] = useState(false)
  const [invoicing,     setInvoicing]     = useState(false)
  const [existingInvoice, setExistingInvoice] = useState(null)
  // The job's invoice, if one exists — turns "Create Invoice" into "View Invoice".
  const [linkedInvoice, setLinkedInvoice] = useState(null)
  const [confirming,    setConfirming]    = useState(false)
  const [photos,        setPhotos]        = useState([])
  const [photosLoading, setPhotosLoading] = useState(false)
  const [photoUploading, setPhotoUploading] = useState(false)
  const [documents,        setDocuments]        = useState([])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [documentUploading, setDocumentUploading] = useState(false)
  const [activity,      setActivity]      = useState([])
  const [activityLoading, setActivityLoading] = useState(false)
  const [jobItems,      setJobItems]      = useState([])
  const [itemsLoading,  setItemsLoading]  = useState(false)
  const [itemsSaving,   setItemsSaving]   = useState(false)
  const [itemsDirty,    setItemsDirty]    = useState(false)
  // What saving the Materials did to the job's invoice, shown under the editor.
  const [itemsNotice,   setItemsNotice]   = useState(null)

  useEffect(() => {
    fetchJob(id)
      .then(data => { setForm(dbToForm(data)); setLoading(false) })
      .catch(err  => { setError(err.message || 'Failed to load job'); setLoading(false) })
    findInvoiceForJob(id).then(setLinkedInvoice).catch(() => setLinkedInvoice(null))
  }, [id])

  // Jobs created before site locations existed (and ones converted from a lead
  // or quote) have an address but no coordinates. The first time an admin opens
  // one, work the location out from the address and save it, so the clock-in
  // check has something to measure against without anyone doing it by hand.
  // Tried once per visit; an admin's own pin is never touched (it has coordinates).
  const autoLocateTried = useRef(false)
  useEffect(() => {
    if (!isAdmin || !form || editing || autoLocateTried.current) return
    if (form.site_lat != null || ['completed', 'invoiced', 'cancelled'].includes(toDbStatus(form.status))) return
    const fields = { address: form.site_address, city: form.site_city, province: form.site_county, postcode: form.site_postcode }
    if (!fields.address?.trim() && !fields.city?.trim()) return

    autoLocateTried.current = true
    lookupSite(fields)
      .then(async found => {
        if (!found) return
        const location = { site_lat: found.lat, site_lng: found.lng, site_geo_source: found.exact ? 'address' : 'approx' }
        await updateJob(id, location)
        setForm(prev => (prev && prev.site_lat == null ? { ...prev, ...location } : prev))
      })
      .catch(() => {})
  }, [isAdmin, form, editing, id])

  useEffect(() => {
    if (activeTab === 'Appointments') loadAppointments()
    if (activeTab === 'Attachments') { loadPhotos(); loadDocuments() }
    if (activeTab === 'Activity') loadActivity()
    if (activeTab === 'Materials') loadJobItems()
  }, [activeTab, id])

  async function loadJobItems() {
    setItemsLoading(true)
    try {
      const data = await fetchJobItems(id)
      setJobItems(data)
      setItemsDirty(false)
    } finally {
      setItemsLoading(false)
    }
  }

  function handleJobItemsChange(next) {
    setJobItems(next)
    setItemsDirty(true)
    setItemsNotice(null)
  }

  async function handleSaveJobItems() {
    setItemsSaving(true)
    setItemsNotice(null)
    try {
      await updateJobItems(id, jobItems)
      setItemsDirty(false)
      // A draft invoice follows the Materials; one already sent is left alone.
      const { state, invoice } = await syncInvoiceToMaterials({ id, quote_id: form.quote_id })
      if (state === 'synced') setItemsNotice({ tone: 'ok', text: `Saved. Draft invoice ${invoice.invoice_number} was updated to match.` })
      if (state === 'locked') setItemsNotice({ tone: 'warn', text: `Saved. Invoice ${invoice.invoice_number} has already been sent, so it was not changed — edit the invoice itself if the customer’s amount needs to change.` })
    } catch (err) {
      setError(err.message || 'Failed to save materials')
    } finally {
      setItemsSaving(false)
    }
  }

  async function loadActivity() {
    setActivityLoading(true)
    try {
      const data = await fetchJobActivity(id)
      setActivity(data)
    } catch (_) {
      // silently fail — activity tab will show empty
    } finally {
      setActivityLoading(false)
    }
  }

  async function handleConfirmComplete() {
    setConfirming(true)
    try {
      await confirmJobComplete(id)
      await handleCompleted()
      if (activeTab === 'Activity') await loadActivity()
    } catch (err) {
      setError(err.message || 'Failed to confirm completion')
    } finally {
      setConfirming(false)
    }
  }

  async function loadAppointments() {
    setApptLoading(true)
    try {
      const data = await fetchAppointmentsForJob(id)
      setAppointments(data)
    } catch (err) {
      // Never fall through to "No appointments scheduled" — that hid a real
      // failure once and made it look like the bookings had vanished.
      setError(`Couldn't load appointments: ${err.message || 'unknown error'}`)
    } finally {
      setApptLoading(false)
    }
  }

  async function loadPhotos() {
    setPhotosLoading(true)
    try {
      const data = await fetchJobPhotos(id)
      setPhotos(data)
    } catch (_) {
      // silently fail — attachments tab will show empty
    } finally {
      setPhotosLoading(false)
    }
  }

  async function handlePhotoFiles(files) {
    setPhotoUploading({ done: 0, total: files.length })
    try {
      const { failed } = await uploadJobPhotos(id, files, 'before', (done, total) => setPhotoUploading({ done, total }))
      await loadPhotos()
      if (failed.length) setError(`${failed.length} of ${files.length} photo${files.length === 1 ? '' : 's'} failed to upload.`)
    } catch (err) {
      setError(err.message || 'Failed to upload photo')
    } finally {
      setPhotoUploading(false)
    }
  }

  async function handlePhotoDelete(photo) {
    try {
      await deleteJobPhoto(photo)
      setPhotos(prev => prev.filter(p => p.id !== photo.id))
    } catch (err) {
      setError(err.message || 'Failed to delete photo')
    }
  }

  async function loadDocuments() {
    setDocumentsLoading(true)
    try {
      const data = await fetchJobDocuments(id)
      setDocuments(data)
    } catch (_) {
      // silently fail — attachments tab will show empty
    } finally {
      setDocumentsLoading(false)
    }
  }

  async function handleDocumentSelect(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setDocumentUploading(true)
    try {
      await uploadJobDocument(id, file)
      await loadDocuments()
    } catch (err) {
      setError(err.message || 'Failed to upload document')
    } finally {
      setDocumentUploading(false)
      e.target.value = ''
    }
  }

  async function handleDocumentDelete(doc) {
    try {
      await deleteJobDocument(doc)
      setDocuments(prev => prev.filter(d => d.id !== doc.id))
    } catch (err) {
      setError(err.message || 'Failed to delete document')
    }
  }

  async function handleCompleted() {
    const data = await fetchJob(id)
    setForm(dbToForm(data))
  }

  async function handleClockIn(assignmentId) {
    try {
      await clockInAssignment(assignmentId)
      await loadAppointments()
    } catch (err) {
      setError(err.message || 'Failed to clock in')
    }
  }

  async function handleResumeAppointment(apptId) {
    try {
      await updateAppointmentStatus(apptId, 'on_site')
      await loadAppointments()
    } catch (err) {
      setError(err.message || 'Failed to update status')
    }
  }

  async function handleSaveTeam(teamMemberIds) {
    setTeamBusy(true)
    try {
      await setAssignmentTeamMembers(editingTeam.id, teamMemberIds)
      await loadAppointments()
      setEditingTeam(null)
    } catch (err) {
      setError(err.message || 'Failed to update team members')
      setEditingTeam(null)
    } finally {
      setTeamBusy(false)
    }
  }

  async function handleClockOut(assignmentId) {
    try {
      await clockOutAssignment(assignmentId)
      await loadAppointments()
    } catch (err) {
      setError(err.message || 'Failed to clock out')
    }
  }

  async function handleCreateInvoice() {
    setInvoicing(true)
    setError(null)
    try {
      // Materials edited on the tab but not yet saved would otherwise be left
      // off the invoice, which bills whatever is saved on the job.
      if (itemsDirty) {
        await updateJobItems(id, jobItems)
        setItemsDirty(false)
      }
      const existing = await findInvoiceForJob(id)
      if (existing) {
        // createInvoiceFromJob tops up an invoice that has no lines yet.
        await createInvoiceFromJob({ id, ...form })
        setExistingInvoice(existing)
        setInvoicing(false)
        return
      }
      const invoice = await createInvoiceFromJob({ id, ...form })
      navigate(`/finance/invoices/${invoice.id}`, { state: { justCreated: true } })
    } catch (err) {
      setError(err.message || 'Failed to create invoice')
      setInvoicing(false)
    }
  }

  function dbToForm(d) {
    return {
      job_ref:            d.job_ref            ?? '',
      quote_id:           d.quote_id           ?? null,
      quote_ref:          d.quotes?.quote_ref  ?? null,
      assigned_to:        d.assigned_to        ?? '',
      status:             toDisplayStatus(d.status),
      job_type:           d.job_type           ?? 'New Job',
      priority:           toDisplayPriority(d.priority),
      customer_id:        d.customer_id        ?? '',
      customer_ref:       d.customer_ref       ?? '',
      customer_job_ref:   d.customer_job_ref   ?? '',
      po_ref:             d.po_ref             ?? '',
      alert_by_email:     d.alert_by_email     ?? false,
      sms_alert:          d.sms_alert          ?? false,
      start_date:         formatDateInput(d.start_date),
      complete_by:        formatDateInput(d.complete_by),
      scheduled_for:      formatDateInput(d.scheduled_for),
      title:              d.title              ?? '',
      description:        d.description        ?? '',
      notes:              d.notes              ?? '',
      contact_name:       d.contact_name       ?? '',
      contact_email:      d.contact_email      ?? '',
      contact_telephone:  d.contact_telephone  ?? '',
      contact_mobile:     d.contact_mobile     ?? '',
      customer_type:      d.customer_type      ?? '',
      site_company:       d.site_company       ?? '',
      site_contact_name:  d.site_contact_name  ?? '',
      site_contact_email: d.site_contact_email ?? '',
      site_telephone:     d.site_telephone     ?? '',
      site_mobile:        d.site_mobile        ?? '',
      site_address:       d.site_address       ?? '',
      site_city:          d.site_city          ?? '',
      site_county:        d.site_county        ?? '',
      site_postcode:      d.site_postcode      ?? '',
      site_country:       d.site_country       ?? 'South Africa',
      site_notes:         d.site_notes         ?? '',
      site_lat:           d.site_lat           ?? null,
      site_lng:           d.site_lng           ?? null,
      site_radius_m:      d.site_radius_m      ?? defaultRadiusM(),
      site_geo_source:    d.site_geo_source    ?? null,
      completion_notes:   d.completion_notes   ?? '',
      materials_used:     d.materials_used     ?? '',
      sign_off_name:      d.sign_off_name      ?? '',
      sign_off_signature: d.sign_off_signature ?? '',
      sign_off_customer_name: d.sign_off_customer_name ?? '',
      payment_type:       d.payment_type       ?? '',
      completed_at:       d.completed_at       ?? '',
    }
  }

  function set(field, value) {
    setForm(prev => ({ ...prev, [field]: value }))
  }

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await updateJob(id, {
        ...form,
        status:      toDbStatus(form.status),
        priority:    form.priority.toLowerCase(),
        customer_id: form.customer_id || null,
        assigned_to: form.assigned_to || null,
        start_date:  form.start_date   || null,
        complete_by: form.complete_by  || null,
        scheduled_for: form.scheduled_for || null,
        contact_telephone: normalizePhone(form.contact_telephone) || null,
        contact_mobile:    normalizePhone(form.contact_mobile)    || null,
        site_telephone:    normalizePhone(form.site_telephone)    || null,
        site_mobile:       normalizePhone(form.site_mobile)       || null,
        customers:   undefined,
        quote_ref:   undefined,
        completed_at: undefined,
      }, `Job details updated by ${currentProfile?.full_name || 'admin'}`)
      setEditing(false)
      if (activeTab === 'Activity') await loadActivity()
    } catch (err) {
      setError(err.message || 'Failed to save changes')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await deleteJob(id)
      navigate(-1)
    } catch (err) {
      setError(err.message || 'Failed to delete job')
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  if (loading) return <PageContainer><p className="text-sm text-gray-400 mt-8">Loading job…</p></PageContainer>
  if (!form)   return <PageContainer><p className="text-sm text-red-500 mt-8">{error || 'Job not found.'}</p></PageContainer>

  const ro        = !editing
  const statusKey = toDbStatus(form.status)

  return (
    <PageContainer>

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">
            {form.title || form.job_ref || 'Job'}
          </h1>
          {form.quote_id && (
            <button type="button" onClick={() => navigate(`/quotes/${form.quote_id}`)}
              className="text-xs text-teal-600 hover:underline mt-0.5">
              ↩ Converted from Quote {form.quote_ref || ''} →
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {editing ? (
            <Fragment key="editing-actions">
              <button type="submit" form="job-detail-form" disabled={saving}
                className="flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors">
                💾 {saving ? 'Saving…' : 'Save'}
              </button>
              <button type="button" onClick={() => { setEditing(false); setError(null) }}
                className="px-4 py-2 rounded text-sm font-medium border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </Fragment>
          ) : editRule.canEdit ? (
            <button key="view-actions" type="button" onClick={() => setEditing(true)}
              className="flex items-center gap-1.5 bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors">
              ✏️ Edit
            </button>
          ) : <EditLockedNote key="view-locked" reason={editRule.reason} />}
          {!editing && !['pending_confirmation', 'completed', 'invoiced', 'cancelled'].includes(statusKey) && (
            <button type="button" onClick={() => setCompleteModal(true)}
              className="flex items-center gap-1.5 bg-green-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-green-700 transition-colors">
              ✅ Complete Job
            </button>
          )}
          {!editing && statusKey === 'pending_confirmation' && isAdmin && (
            <button type="button" onClick={handleConfirmComplete} disabled={confirming}
              className="flex items-center gap-1.5 bg-amber-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-amber-700 disabled:opacity-50 transition-colors">
              {confirming ? 'Confirming…' : '✔ Confirm Complete'}
            </button>
          )}
          {!editing && linkedInvoice && (
            <button type="button" onClick={() => navigate(`/finance/invoices/${linkedInvoice.id}`)}
              className="flex items-center gap-1.5 bg-teal-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-teal-700 transition-colors">
              📄 View Invoice
            </button>
          )}
          {!editing && !linkedInvoice && statusKey === 'completed' && (
            <button type="button" onClick={handleCreateInvoice} disabled={invoicing}
              className="flex items-center gap-1.5 bg-teal-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 transition-colors">
              {invoicing ? 'Creating…' : '➜ Create Invoice'}
            </button>
          )}
          <button type="button" onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 bg-blue-500 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-600 transition-colors">
            ← Back
          </button>
          <button type="button" onClick={() => setConfirmDelete(true)}
            className="flex items-center gap-1.5 bg-red-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-red-700 transition-colors">
            🗑 Delete
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-gray-300 overflow-x-auto">
        {TABS.filter(tab => tab !== 'Sign-off' || form.sign_off_signature).map(tab => {
          const active  = tab === activeTab
          const enabled = true
          return (
            <button key={tab} type="button"
              onClick={() => enabled && setActiveTab(tab)}
              className={[
                'px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors',
                active
                  ? 'border-blue-600 text-white bg-blue-600'
                  : enabled
                    ? 'border-transparent text-gray-600 hover:text-blue-600 hover:border-blue-300'
                    : 'border-transparent text-gray-400 cursor-not-allowed',
              ].join(' ')}>
              {tab}
            </button>
          )
        })}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded mt-3">{error}</div>
      )}

      {/* Materials tab panel */}
      {activeTab === 'Materials' && (
        <div className="border border-gray-200 border-t-0 rounded-b-xl p-6 bg-gray-50">
          {itemsLoading ? (
            <p className="text-sm text-gray-400">Loading materials…</p>
          ) : (
            <>
              <LineItemsEditor items={jobItems} catalogue={catalogue} onChange={handleJobItemsChange}
                onCatalogueItemCreated={reloadCatalogue} />
              {itemsNotice && (
                <p className={`mt-3 text-sm px-3 py-2 rounded border ${itemsNotice.tone === 'ok' ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
                  {itemsNotice.text}
                </p>
              )}
              <div className="flex justify-end mt-4">
                <button type="button" onClick={handleSaveJobItems} disabled={!itemsDirty || itemsSaving}
                  className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-semibold hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
                  {itemsSaving ? 'Saving…' : 'Save Materials'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Appointments tab panel */}
      {activeTab === 'Appointments' && (
        <div className="bg-white border border-gray-200 border-t-0 rounded-b-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-gray-700">Scheduled Appointments</h2>
            <button
              type="button"
              onClick={() => setApptModal(true)}
              className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-blue-700 transition-colors"
            >
              + New Appointment
            </button>
          </div>
          {apptLoading ? (
            <p className="text-sm text-gray-400">Loading appointments…</p>
          ) : appointments.length === 0 ? (
            <p className="text-sm text-gray-400 italic">No appointments scheduled for this job yet.</p>
          ) : (
            <div className="space-y-3">
              {appointments.map(appt => {
                const start = new Date(appt.scheduled_start)
                const end   = new Date(appt.scheduled_end)
                const assignments = appt.appointment_assignments || []
                return (
                  <div key={appt.id} className="border border-gray-100 rounded-lg overflow-hidden">
                    <div className="flex items-center justify-between p-3 bg-gray-50">
                      <div className="text-sm font-medium text-gray-800">
                        {start.toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                        {' · '}
                        {start.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}
                        {' — '}
                        {end.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                          appt.status === 'completed' ? 'bg-green-100 text-green-700' :
                          appt.status === 'on_site'   ? 'bg-slate-100 text-slate-700' :
                          appt.status === 'cancelled' ? 'bg-gray-100 text-gray-500'  :
                          'bg-blue-100 text-blue-700'
                        }`}>
                          {appt.status?.replace(/_/g, ' ')}
                        </span>
                        {isAdmin && PAUSED_STATUSES.includes(appt.status) && (
                          <button
                            type="button"
                            onClick={() => handleResumeAppointment(appt.id)}
                            className="bg-green-600 text-white px-2.5 py-1 rounded text-xs font-semibold hover:bg-green-700 transition-colors"
                          >
                            Set On Site
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingAppt(appt)}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                        >
                          Edit
                        </button>
                      </div>
                    </div>

                    {assignments.length === 0 ? (
                      <p className="text-xs text-gray-400 italic px-3 py-2">No technicians assigned to this appointment.</p>
                    ) : (
                      <div className="divide-y divide-gray-50">
                        {assignments.map(a => {
                          // Helpers the technician picked when clocking in. They share the
                          // technician's on-site window, so their hours for this appointment
                          // are the same actual_start -> actual_end.
                          const crew = (a.assignment_team_members || []).map(t => t.team_members).filter(Boolean)
                          const duration = onSiteDuration(a.actual_start, a.actual_end)
                          return (
                            <div key={a.id} className="px-3 py-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <Avatar name={a.profiles?.full_name} color={a.profiles?.color || '#3B82F6'} url={a.profiles?.avatar_url} size={24} />
                                  <div>
                                    <div className="text-sm text-gray-800">
                                      {a.profiles?.full_name || 'Unknown'}
                                      <span className="text-xs text-gray-400 font-normal"> · Technician</span>
                                    </div>
                                    <div className="text-xs text-gray-400">
                                      {a.actual_start
                                        ? `Started ${new Date(a.actual_start).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}`
                                        : 'Not started'}
                                      {a.actual_end && ` · Finished ${new Date(a.actual_end).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}`}
                                      {duration && (duration === 'In progress' ? ' · On site now' : ` · ${duration} on site`)}
                                    </div>
                                    {a.times_adjusted_at && (
                                      <div className="text-[11px] text-amber-600">
                                        Adjusted by {a.times_adjusted_by_name || 'an admin'} · {new Date(a.times_adjusted_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}
                                        {a.original_actual_start && ` · originally clocked in ${new Date(a.original_actual_start).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}`}
                                      </div>
                                    )}
                                    <GeoCheckBadge assignment={a} isAdmin={isAdmin} onChanged={loadAppointments} />
                                    {isAdmin && (
                                      <button type="button" onClick={() => setEditingClock(a)}
                                        className="text-[11px] font-semibold text-blue-600 hover:text-blue-700">
                                        {a.actual_start ? 'Edit clock times' : 'Enter clock times'}
                                      </button>
                                    )}
                                    {isAdmin && a.actual_start && (
                                      <button type="button" onClick={() => setEditingTeam(a)}
                                        className="ml-3 text-[11px] font-semibold text-blue-600 hover:text-blue-700">
                                        Add / edit team members
                                      </button>
                                    )}
                                  </div>
                                </div>
                                {a.technician_id === currentProfile?.id ? (
                                  // This assignment is the logged-in admin's own — send them through
                                  // the exact same accept/attend/complete/sign-off flow a technician
                                  // uses, scoped to just this appointment, rather than letting them
                                  // toggle the shared status on behalf of everyone assigned.
                                  <button type="button" onClick={() => navigate(`/my-jobs/${appt.id}`)}
                                    className="bg-indigo-600 text-white px-3 py-1 rounded text-xs font-semibold hover:bg-indigo-700 transition-colors">
                                    {PENDING_RESPONSE_STATUSES.includes(appt.status) ? 'Accept / Decline' : 'Open My Job'}
                                  </button>
                                ) : !a.actual_start ? (
                                  <button type="button" onClick={() => handleClockIn(a.id)}
                                    className="bg-blue-600 text-white px-3 py-1 rounded text-xs font-semibold hover:bg-blue-700 transition-colors">
                                    Clock In
                                  </button>
                                ) : !a.actual_end ? (
                                  <button type="button" onClick={() => handleClockOut(a.id)}
                                    className="bg-green-600 text-white px-3 py-1 rounded text-xs font-semibold hover:bg-green-700 transition-colors">
                                    Clock Out
                                  </button>
                                ) : (
                                  <span className="text-xs text-green-600 font-medium">Done</span>
                                )}
                              </div>

                              {crew.length > 0 && (
                                <div className="mt-2 ml-8 border-l-2 border-gray-100 pl-3 space-y-1">
                                  <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                                    On site with ({crew.length})
                                  </p>
                                  {crew.map(m => (
                                    <div key={m.id} className="flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() => navigate(`/users/team/${m.id}`)}
                                        className="text-xs text-blue-600 hover:text-blue-700 font-medium truncate text-left"
                                      >
                                        {m.full_name}
                                        {m.is_casual && <span className="ml-1 text-[10px] font-semibold text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-1.5 py-0.5 align-middle">Casual</span>}
                                        {m.role_title && <span className="text-gray-400 font-normal"> · {m.role_title}</span>}
                                      </button>
                                      <span className="text-xs text-gray-400 shrink-0">
                                        {a.actual_start
                                          ? `${new Date(a.actual_start).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })} – ${a.actual_end ? new Date(a.actual_end).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '…'}${duration && duration !== 'In progress' ? ` · ${duration}` : ''}`
                                          : 'Not started'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Activity tab panel */}
      {activeTab === 'Activity' && (
        <div className="bg-white border border-gray-200 border-t-0 rounded-b-xl p-6">
          <h2 className="text-sm font-bold text-gray-700 mb-4">Activity Timeline</h2>
          {activityLoading ? (
            <p className="text-sm text-gray-400">Loading activity…</p>
          ) : activity.length === 0 ? (
            <p className="text-sm text-gray-400 italic">No activity recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {activity.map(entry => (
                <div key={entry.id} className="flex items-start gap-3">
                  <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${ACTIVITY_DOT_COLORS[entry.action] || 'bg-gray-400'}`} />
                  <div>
                    <p className="text-sm text-gray-800">{entry.detail || entry.action}</p>
                    <p className="text-xs text-gray-400">{formatDateTime(entry.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Attachments tab panel */}
      {activeTab === 'Attachments' && (
        <div className="bg-white border border-gray-200 border-t-0 rounded-b-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-gray-700">Photos &amp; Attachments</h2>
            <PhotoPicker
              onFiles={handlePhotoFiles}
              disabled={!!photoUploading}
              align="right"
              className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-blue-700 transition-colors disabled:opacity-60"
            >
              {photoUploading ? `Uploading ${Math.min(photoUploading.done + 1, photoUploading.total)} of ${photoUploading.total}…` : '+ Upload Photos'}
            </PhotoPicker>
          </div>
          {photosLoading ? (
            <p className="text-sm text-gray-400">Loading photos…</p>
          ) : photos.length === 0 ? (
            <p className="text-sm text-gray-400 italic">No photos uploaded for this job yet.</p>
          ) : (
            <div className="space-y-6">
              {['before', 'after'].map(stage => {
                const group = photos.filter(p => (p.stage || 'before') === stage)
                if (group.length === 0) return null
                return (
                  <div key={stage}>
                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">
                      {stage === 'before' ? 'Before Job' : 'After Job'}
                    </h3>
                    <div className="grid grid-cols-4 gap-4">
                      {group.map(photo => {
                        const isAdminPhoto = photo.profiles?.role === 'admin'
                        return (
                          <div key={photo.id} className="group relative border border-gray-100 rounded-lg overflow-hidden">
                            {photo.url
                              ? <img src={photo.url} alt={photo.file_name} className="w-full h-28 object-cover" />
                              : <div className="w-full h-28 bg-gray-50 flex items-center justify-center text-xs text-gray-400">No preview</div>
                            }
                            <span className={`absolute bottom-9 left-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ${isAdminPhoto ? 'bg-purple-600/90 text-white' : 'bg-blue-600/90 text-white'}`}>
                              {isAdminPhoto ? 'Admin' : 'Technician'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handlePhotoDelete(photo)}
                              className="absolute top-1 right-1 bg-red-600 text-white text-xs w-5 h-5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              ×
                            </button>
                            <p className="text-xs text-gray-500 px-1.5 py-1 truncate">{photo.file_name}</p>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="flex items-center justify-between mt-8 mb-4 pt-6 border-t border-gray-100">
            <h2 className="text-sm font-bold text-gray-700">Documents</h2>
            <label className="bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer">
              {documentUploading ? 'Uploading…' : '+ Upload Document'}
              <input type="file" className="hidden" disabled={documentUploading} onChange={handleDocumentSelect} />
            </label>
          </div>
          {documentsLoading ? (
            <p className="text-sm text-gray-400">Loading documents…</p>
          ) : documents.length === 0 ? (
            <p className="text-sm text-gray-400 italic">No documents uploaded for this job yet.</p>
          ) : (
            <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
              {documents.map(doc => {
                const isAdminDoc = doc.profiles?.role === 'admin'
                return (
                  <div key={doc.id} className="flex items-center justify-between px-3 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-lg">📄</span>
                      <div className="min-w-0">
                        {doc.url
                          ? <a href={doc.url} target="_blank" rel="noreferrer" className="text-sm text-blue-600 hover:underline truncate block">{doc.file_name}</a>
                          : <p className="text-sm text-gray-800 truncate">{doc.file_name}</p>
                        }
                        <p className="text-xs text-gray-400">{formatFileSize(doc.file_size)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${isAdminDoc ? 'bg-purple-600/90 text-white' : 'bg-blue-600/90 text-white'}`}>
                        {isAdminDoc ? 'Admin' : 'Technician'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDocumentDelete(doc)}
                        className="text-red-600 hover:text-red-700 text-xs font-semibold"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Sign-off tab panel */}
      {activeTab === 'Sign-off' && (
        <div className="bg-white border border-gray-200 border-t-0 rounded-b-xl p-6">
          <h2 className="text-sm font-bold text-gray-700 mb-4">Sign-off</h2>
          <div className="max-w-md space-y-4">
            <Field label="Signed Off By">
              <p className="py-1.5 text-sm text-gray-800 font-medium">{form.sign_off_name || '—'}</p>
            </Field>
            <Field label="Customer Name">
              <p className="py-1.5 text-sm text-gray-800 font-medium">{form.sign_off_customer_name || '—'}</p>
            </Field>
            <Field label="Payment Type">
              <p className="py-1.5 text-sm text-gray-800 font-medium">{form.payment_type || '—'}</p>
            </Field>
            <Field label="Date &amp; Time">
              <p className="py-1.5 text-sm text-gray-800">
                {form.completed_at
                  ? new Date(form.completed_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
                  : '—'}
              </p>
            </Field>
            <Field label="Signature">
              {form.sign_off_signature
                ? <img src={form.sign_off_signature} alt="Sign-off signature" className="border border-gray-200 rounded bg-white w-full max-w-xs" />
                : <p className="py-1.5 text-sm text-gray-400 italic">No signature captured.</p>
              }
            </Field>
          </div>
        </div>
      )}

      {/* Form */}
      <form id="job-detail-form" onSubmit={handleSave} style={{ display: activeTab === 'Job Details' ? undefined : 'none' }}>
        <div className="bg-white border border-gray-200 border-t-0 rounded-b-xl p-6">
          <div className="grid grid-cols-3 gap-8">

            {/* Column 1: Customer Details */}
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-blue-600 pb-2 border-b border-gray-100">Customer Details</h2>

              <Field label="Customer" required>
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">
                      {customers.find(c => c.id === form.customer_id)?.customer_name || '—'}
                    </p>
                  : <select required value={form.customer_id} onChange={e => set('customer_id', e.target.value)} className={inputCls}>
                      <option value="">Select Customer</option>
                      {customers.map(c => <option key={c.id} value={c.id}>{c.customer_name}</option>)}
                    </select>
                }
              </Field>

              <Field label="Contact Name">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.contact_name || '—'}</p>
                  : <input value={form.contact_name} onChange={e => set('contact_name', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Contact Email">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.contact_email || '—'}</p>
                  : <EmailsInput value={form.contact_email} onChange={v => set('contact_email', v)} className={inputCls} />
                }
              </Field>

              <Field label="Telephone">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.contact_telephone || '—'}</p>
                  : <input type="tel" value={form.contact_telephone} onChange={e => set('contact_telephone', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Mobile">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.contact_mobile || '—'}</p>
                  : <input type="tel" value={form.contact_mobile} onChange={e => set('contact_mobile', e.target.value)} className={inputCls} />
                }
              </Field>
            </div>

            {/* Column 2: Site Details */}
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-blue-600 pb-2 border-b border-gray-100">Site Details</h2>

              <Field label="Site Company">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_company || '—'}</p>
                  : <input value={form.site_company} onChange={e => set('site_company', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Site Contact">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_contact_name || '—'}</p>
                  : <input value={form.site_contact_name} onChange={e => set('site_contact_name', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Site Email">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_contact_email || '—'}</p>
                  : <EmailsInput value={form.site_contact_email} onChange={v => set('site_contact_email', v)} className={inputCls} />
                }
              </Field>

              <Field label="Site Telephone">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_telephone || '—'}</p>
                  : <input type="tel" value={form.site_telephone} onChange={e => set('site_telephone', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Site Mobile">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_mobile || '—'}</p>
                  : <input type="tel" value={form.site_mobile} onChange={e => set('site_mobile', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Address">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800 whitespace-pre-line">{form.site_address || '—'}</p>
                  : <SiteAddressInput
                      value={form}
                      onChange={patch => setForm(prev => ({ ...prev, ...patch }))}
                      onPicked={setPicked}
                      placeholder="Start typing the site address…"
                      className={`${inputCls} resize-none`} />
                }
              </Field>

              <Field label="City">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_city || '—'}</p>
                  : <input value={form.site_city} onChange={e => set('site_city', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="County">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_county || '—'}</p>
                  : <input value={form.site_county} onChange={e => set('site_county', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Postcode">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_postcode || '—'}</p>
                  : <input value={form.site_postcode} onChange={e => set('site_postcode', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Country">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.site_country || '—'}</p>
                  : <select value={form.site_country} onChange={e => set('site_country', e.target.value)} className={inputCls}>
                      {COUNTRIES.map(c => <option key={c}>{c}</option>)}
                    </select>
                }
              </Field>

              <Field label="Map Location">
                <SiteLocationPicker
                  value={form}
                  onChange={patch => setForm(prev => ({ ...prev, ...patch }))}
                  picked={picked}
                  readOnly={ro}
                />
              </Field>

              <Field label="Site Notes">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800 whitespace-pre-line">{form.site_notes || '—'}</p>
                  : <textarea rows={3} value={form.site_notes} onChange={e => set('site_notes', e.target.value)}
                      className={`${inputCls} resize-none`} />
                }
              </Field>
            </div>

            {/* Column 3: Job Details */}
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-blue-600 pb-2 border-b border-gray-100">Job Details</h2>

              <Field label="Job Ref">
                <p className="py-1.5 text-sm text-gray-800 font-mono">{form.job_ref || '—'}</p>
              </Field>

              <Field label="Status">
                {ro
                  ? <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_COLORS[statusKey] ?? 'bg-gray-100 text-gray-600'}`}>
                      {form.status}
                    </span>
                  : <select value={form.status} onChange={e => set('status', e.target.value)} className={inputCls}>
                      {STATUSES.map(s => <option key={s}>{s}</option>)}
                    </select>
                }
              </Field>

              <Field label="Job Type">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.job_type || '—'}</p>
                  : <select value={form.job_type} onChange={e => set('job_type', e.target.value)} className={inputCls}>
                      {jobTypes(form.job_type).map(t => <option key={t}>{t}</option>)}
                    </select>
                }
              </Field>

              <Field label="Assigned To">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">
                      {profiles.find(p => p.id === form.assigned_to)?.full_name || '—'}
                    </p>
                  : <select value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} className={inputCls}>
                      <option value="">— Unassigned —</option>
                      {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                    </select>
                }
              </Field>

              <Field label="Priority">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.priority || '—'}</p>
                  : <select value={form.priority} onChange={e => set('priority', e.target.value)} className={inputCls}>
                      {PRIORITIES.map(p => <option key={p}>{p}</option>)}
                    </select>
                }
              </Field>

              <Field label="Customer Ref">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.customer_ref || '—'}</p>
                  : <input value={form.customer_ref} onChange={e => set('customer_ref', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Customer Job Ref">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.customer_job_ref || '—'}</p>
                  : <input value={form.customer_job_ref} onChange={e => set('customer_job_ref', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="PO Ref">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.po_ref || '—'}</p>
                  : <input value={form.po_ref} onChange={e => set('po_ref', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Start Date">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.start_date || '—'}</p>
                  : <input type="date" value={form.start_date} onChange={e => set('start_date', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Complete By">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.complete_by || '—'}</p>
                  : <input type="date" value={form.complete_by} onChange={e => set('complete_by', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Scheduled For">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.scheduled_for || '—'}</p>
                  : <input type="date" value={form.scheduled_for} onChange={e => set('scheduled_for', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Title">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.title || '—'}</p>
                  : <input value={form.title} onChange={e => set('title', e.target.value)} className={inputCls} />
                }
              </Field>

              <Field label="Description">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800 whitespace-pre-line">{form.description || '—'}</p>
                  : <textarea rows={3} value={form.description} onChange={e => set('description', e.target.value)}
                      className={`${inputCls} resize-none`} />
                }
              </Field>

              <Field label="Internal Notes">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800 whitespace-pre-line">{form.notes || '—'}</p>
                  : <textarea rows={3} value={form.notes} onChange={e => set('notes', e.target.value)}
                      className={`${inputCls} resize-none`} />
                }
              </Field>

              <Field label="Email Alert">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.alert_by_email ? 'Yes' : 'No'}</p>
                  : <label className="flex items-center gap-2 text-sm text-gray-700 mt-1">
                      <input type="checkbox" checked={form.alert_by_email}
                        onChange={e => set('alert_by_email', e.target.checked)}
                        className="w-4 h-4 rounded border-gray-300" />
                      Send email alert to customer
                    </label>
                }
              </Field>

              <Field label="On Route WhatsApp Alert">
                {ro
                  ? <p className="py-1.5 text-sm text-gray-800">{form.sms_alert ? 'Yes' : 'No'}</p>
                  : <div className="flex items-center gap-4 mt-1 text-sm text-gray-700">
                      <label className="flex items-center gap-1.5">
                        <input type="radio" name="sms_alert" checked={form.sms_alert}
                          onChange={() => set('sms_alert', true)} /> Yes
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input type="radio" name="sms_alert" checked={!form.sms_alert}
                          onChange={() => set('sms_alert', false)} /> No
                      </label>
                    </div>
                }
              </Field>
            </div>

          </div>
        </div>
      </form>

      {/* New appointment modal */}
      {apptModal && (
        <AppointmentModal
          presetJobId={id}
          onClose={() => setApptModal(false)}
          onSaved={loadAppointments}
        />
      )}

      {/* Edit appointment modal — updates the existing appointment (e.g. to
          assign a technician) instead of creating a duplicate one */}
      {editingAppt && (
        <AppointmentModal
          appointment={editingAppt}
          presetJobId={id}
          onClose={() => setEditingAppt(null)}
          onSaved={loadAppointments}
        />
      )}

      {/* Admin correction of one person's on-site clock times */}
      {editingClock && (
        <EditClockTimesModal
          assignment={editingClock}
          crew={(editingClock.assignment_team_members || []).map(t => t.team_members).filter(Boolean)}
          onClose={() => setEditingClock(null)}
          onSaved={loadAppointments}
        />
      )}

      {editingTeam && (
        <SelectTeamModal
          busy={teamBusy}
          existing={(editingTeam.assignment_team_members || []).map(t => t.team_members).filter(Boolean)}
          onConfirm={handleSaveTeam}
          onClose={() => setEditingTeam(null)}
        />
      )}

      {/* Complete job modal */}
      {completeModal && (
        <CompleteJobModal
          jobId={id}
          signOffName={currentProfile?.full_name || 'Unknown'}
          onClose={() => setCompleteModal(false)}
          onCompleted={handleCompleted}
        />
      )}

      {/* Duplicate invoice modal */}
      {existingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Invoice Already Exists</h3>
            <p className="text-sm text-gray-600">
              An invoice has already been created for this job — Invoice #
              <span className="font-semibold">{existingInvoice.invoice_number}</span>.
            </p>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => navigate(`/finance/invoices/${existingInvoice.id}`)}
                className="flex-1 bg-teal-600 text-white py-2 rounded text-sm font-semibold hover:bg-teal-700 transition-colors">
                View Invoice
              </button>
              <button type="button" onClick={() => setExistingInvoice(null)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
            <h3 className="text-base font-bold text-gray-900">Delete Job?</h3>
            <p className="text-sm text-gray-600">
              This will remove{' '}
              <span className="font-semibold">{form.title || form.job_ref || 'this job'}</span>{' '}
              from all job lists and move it to Archives, where it can still be found later.
            </p>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={handleDelete} disabled={deleting}
                className="flex-1 bg-red-600 text-white py-2 rounded text-sm font-semibold hover:bg-red-700 disabled:opacity-50 transition-colors">
                {deleting ? 'Archiving…' : 'Yes, Archive'}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)}
                className="flex-1 border border-gray-300 text-gray-600 py-2 rounded text-sm font-medium hover:bg-gray-50 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </PageContainer>
  )
}
