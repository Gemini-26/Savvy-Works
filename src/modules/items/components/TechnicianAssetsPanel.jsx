import { useEffect, useRef, useState } from 'react'
import { GripVertical, Search } from 'lucide-react'
import {
  fetchAssetLists, createAssetList, updateAssetList, deleteAssetList, duplicateAssetList,
  removeListItem, requestRecall, fetchMyRecalls, confirmReturnPin, deleteAsset, updateListItemQuantity,
  reorderListItems,
} from '../services/assetService'
import AddListItemModal from './AddListItemModal'
import DuplicateListModal from './DuplicateListModal'
import PinDialog from './PinDialog'
import EditAssetModal from './EditAssetModal'
import DriverVehiclePanel from './vehicles/DriverVehiclePanel'
import PersonToolChecksPanel from './toolchecks/PersonToolChecksPanel'
import ConfirmDialog from '../../../shared/components/ConfirmDialog'
import { useDragReorder } from '../../../shared/hooks/useDragReorder'
import { useAssetCategories } from '../hooks/useAssetCategories'
import { formatCurrency } from '../../../shared/utils/formatCurrency'

const inputCls = 'px-3 py-2 text-sm rounded-lg border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'

// Every word typed must appear somewhere in the item's details.
function matchesSearch(item, words) {
  const a = item.asset || {}
  const text = [a.name, a.barcode, a.serial_number, a.owner?.full_name].filter(Boolean).join(' ').toLowerCase()
  return words.every(w => text.includes(w))
}

// Type a quantity and carry on: Enter, Tab or clicking away saves it in the
// background (0 = none left; blank puts the old number back). Nothing is locked or reloaded meanwhile.
function QuantityInput({ quantity, label, onSave }) {
  const [draft, setDraft] = useState(null) // null = not being edited

  function commit() {
    const qty = Math.floor(Number(draft))
    if (draft?.trim() && qty >= 0 && qty !== quantity) onSave(qty)
    setDraft(null)
  }

  return (
    <input
      type="number" min="0" step="1" inputMode="numeric" aria-label={label}
      value={draft ?? quantity}
      onFocus={e => e.target.select()}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      className="w-14 px-1.5 py-0.5 text-xs rounded border border-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
    />
  )
}

function ListCard({ list, technicians, categories, adminProfile, recallByAssetId, onChanged, onNotice, onQuantity, onReorder, searchWords }) {
  const searching = searchWords.length > 0
  const visibleItems = (list.items || []).filter(i => matchesSearch(i, searchWords))
  const itemIds = visibleItems.map(i => i.id)
  const { listRef, draggingId, rowStyle, handleProps } = useDragReorder(itemIds, ids => onReorder(list, ids))
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(list.name)
  const [adding, setAdding] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [pinRecall, setPinRecall] = useState(null)
  const [pinError, setPinError] = useState(null)
  const [editingItem, setEditingItem] = useState(null)
  const [deletingItem, setDeletingItem] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function handleRename() {
    setBusy(true)
    setError(null)
    try {
      await updateAssetList(list.id, { name, assignedTo: list.assigned_to })
      setRenaming(false)
      onChanged()
    } catch (err) {
      setError(err.message || 'Failed to rename')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    setBusy(true)
    setError(null)
    try {
      await deleteAssetList(list.id)
      onChanged()
    } catch (err) {
      setError(err.message || 'Failed to delete list')
      setBusy(false)
    }
  }

  async function handleDuplicate({ name: newName, assignedTo }) {
    setBusy(true)
    setError(null)
    try {
      await duplicateAssetList(list.id, { name: newName, assignedTo })
      setDuplicating(false)
      // The copy lands on whoever it was assigned to, which is usually not
      // the technician whose panel this is — say where it went, or it looks
      // like nothing happened.
      const target = technicians.find(t => t.id === assignedTo)
      onNotice?.(`Duplicated "${list.name}" as "${newName.trim()}" — ${target ? `assigned to ${target.full_name}` : 'unassigned'}.`)
      onChanged()
    } catch (err) {
      setError(err.message || 'Failed to duplicate')
    } finally {
      setBusy(false)
    }
  }

  // Removing an item that's physically with the technician requires
  // the same PIN-verified recall as anywhere else — no admin shortcut
  // to just take it back. Items never assigned (no holder) can be
  // dropped from the list immediately.
  async function handleStartRemove(item) {
    if (!item.asset.holder_id) {
      setBusy(true)
      setError(null)
      try {
        await removeListItem(item.id)
        onChanged()
      } catch (err) {
        setError(err.message || 'Failed to remove item')
      } finally {
        setBusy(false)
      }
      return
    }
    setBusy(true)
    setError(null)
    try {
      await requestRecall(item.asset.id, adminProfile?.id, { toStoreroom: true })
      onChanged()
    } catch (err) {
      setError(err.message || 'Failed to start recall')
    } finally {
      setBusy(false)
    }
  }

  async function handleConfirmRemovePin(item, pin) {
    const recall = recallByAssetId[item.asset.id]
    if (!recall) return
    setBusy(true)
    setPinError(null)
    try {
      await confirmReturnPin(recall.id, pin)
      await removeListItem(item.id)
      setPinRecall(null)
      onChanged()
    } catch (err) {
      setPinError(err.message || 'Incorrect PIN')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteItem() {
    if (!deletingItem) return
    setBusy(true)
    setError(null)
    try {
      await deleteAsset(deletingItem.asset.id)
      await removeListItem(deletingItem.id)
      setDeletingItem(null)
      onChanged()
    } catch (err) {
      setError(err.message || 'Failed to delete item')
    } finally {
      setBusy(false)
    }
  }

  const liability = (list.items || []).reduce((s, i) => s + Number(i.asset?.value || 0) * (i.quantity ?? 1), 0)

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <div className="flex items-start justify-between mb-2">
        {renaming ? (
          <div className="flex gap-2 items-center">
            <input value={name} onChange={e => setName(e.target.value)} className={inputCls} />
            <button disabled={busy} onClick={handleRename} className="text-xs font-medium text-blue-600">Save</button>
            <button onClick={() => { setRenaming(false); setName(list.name) }} className="text-xs text-gray-500">Cancel</button>
          </div>
        ) : (
          <div>
            <p className="text-sm font-bold text-gray-900">{list.name}</p>
            <p className="text-xs text-gray-500">{(list.items || []).length} item{(list.items || []).length === 1 ? '' : 's'} · Liability: {formatCurrency(liability)}{searching ? ` · ${visibleItems.length} found` : ''}</p>
          </div>
        )}
        <div className="flex gap-3 text-xs">
          <button onClick={() => setAdding(true)} className="text-blue-600 font-medium">+ Add</button>
          <button onClick={() => setRenaming(true)} className="text-gray-600 font-medium">Rename</button>
          <button onClick={() => setDuplicating(true)} className="text-gray-600 font-medium">Duplicate</button>
          <button disabled={busy} onClick={handleDelete} className="text-red-600 font-medium">Delete</button>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-3 py-2 rounded-lg mb-2">{error}</div>}

      {(list.items || []).length === 0 ? (
        <p className="text-xs text-gray-400">No items yet.</p>
      ) : (
        <ul ref={listRef} className={`divide-y divide-gray-100 border border-gray-100 rounded-lg ${draggingId ? 'select-none' : ''}`}>
          {visibleItems.map(item => {
            const recall = item.asset?.holder_id ? recallByAssetId[item.asset.id] : null
            return (
              <li key={item.id} data-drag-row style={rowStyle(item.id)}
                className={`flex items-center justify-between ${searching ? 'pl-3' : 'pl-1'} pr-3 py-2 text-sm bg-white ${draggingId === item.id ? 'shadow-lg rounded-lg' : ''}`}>
                <div className="flex items-center gap-1 min-w-0">
                  {/* Not while searching: a place among the results says nothing about the full list. */}
                  {!searching && list.items.length > 1 && (
                    <button type="button" {...handleProps(item.id)} title="Drag to move"
                      aria-label={`Move ${item.asset?.name}: drag, or use the up and down arrow keys`}
                      className={`p-1.5 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 shrink-0 ${draggingId === item.id ? 'cursor-grabbing' : 'cursor-grab'}`}>
                      <GripVertical size={16} />
                    </button>
                  )}
                  <button onClick={() => setEditingItem(item)} className="text-gray-900 hover:text-blue-600 hover:underline text-left">
                    {item.asset?.name}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-400">Owner: {item.asset?.owner?.full_name || 'Office'}</span>
                  <span className="flex items-center gap-1 text-xs text-gray-500">
                    Qty
                    <QuantityInput quantity={item.quantity ?? 1} label={`Quantity of ${item.asset?.name}`}
                      onSave={qty => onQuantity(list, item, qty)} />
                  </span>
                  <span className="text-xs text-gray-500">{formatCurrency(item.asset?.value)} each · {formatCurrency(Number(item.asset?.value || 0) * (item.quantity ?? 1))} total</span>
                  <button disabled={busy} onClick={() => setEditingItem(item)} className="text-xs font-medium text-blue-600">Edit</button>
                  {recall && recall.status === 'approved' ? (
                    <button disabled={busy} onClick={() => { setPinRecall({ item, recall }); setPinError(null) }} className="text-xs font-medium text-blue-600">Enter PIN</button>
                  ) : recall && recall.status === 'pending' ? (
                    <span className="text-xs text-amber-600">Recall pending</span>
                  ) : (
                    <button disabled={busy} onClick={() => handleStartRemove(item)} className="text-xs text-gray-500">
                      {item.asset?.holder_id ? 'Recall to remove' : 'Remove'}
                    </button>
                  )}
                  <button disabled={busy} onClick={() => setDeletingItem(item)} className="text-xs text-red-600">Delete</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {adding && (
        <AddListItemModal list={list} listType={list.list_type} technicianId={list.assigned_to}
          onClose={() => setAdding(false)} onAdded={() => { setAdding(false); onChanged() }} />
      )}

      {duplicating && (
        <DuplicateListModal list={list} technicians={technicians} saving={busy}
          onClose={() => setDuplicating(false)} onConfirm={handleDuplicate} />
      )}

      {pinRecall && (
        <PinDialog title={`Confirm return of ${pinRecall.item.asset?.name}`} saving={busy} error={pinError}
          onCancel={() => setPinRecall(null)} onConfirm={pin => handleConfirmRemovePin(pinRecall.item, pin)} />
      )}

      {editingItem && (
        <EditAssetModal asset={editingItem.asset} categories={categories} technicians={technicians}
          onClose={() => setEditingItem(null)} onSaved={() => { setEditingItem(null); onChanged() }} />
      )}

      {deletingItem && (
        <ConfirmDialog title={`Delete ${deletingItem.asset?.name}?`}
          message="This removes it from the storeroom and every technician's list. This can't be undone."
          confirmLabel="Delete" busy={busy}
          onConfirm={handleDeleteItem} onCancel={() => setDeletingItem(null)} />
      )}
    </div>
  )
}

function ListTypeTab({ technician, listType, technicians, categories, adminProfile, onListsChanged }) {
  const [lists, setLists] = useState([])
  const [recallByAssetId, setRecallByAssetId] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [creatingName, setCreatingName] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)

  // Quantity and order changes show at once and save in the background, one
  // after the other. `edits` counts them, so a refresh that was already on its
  // way can't put back what was there before.
  const saves = useRef(Promise.resolve())
  const edits = useRef(0)
  const loadSeq = useRef(0)

  useEffect(() => { load() }, [technician.id, listType])

  // After a change, refresh behind the scenes: the lists stay on screen, so
  // the page doesn't blank or jump back to the top.
  const refresh = () => load({ quiet: true })

  async function load({ quiet = false } = {}) {
    const seq = ++loadSeq.current
    if (!quiet) { setLoading(true); setError(null) }
    try {
      await saves.current
      const editsBefore = edits.current
      const [listData, recalls] = await Promise.all([
        fetchAssetLists(listType, technician.id),
        adminProfile ? fetchMyRecalls(adminProfile.id) : Promise.resolve([]),
      ])
      if (seq !== loadSeq.current) return
      if (edits.current !== editsBefore) return refresh()
      setLists(listData)
      setRecallByAssetId(Object.fromEntries(recalls.map(r => [r.asset_id, r])))
      onListsChanged?.()
    } catch (err) {
      if (seq === loadSeq.current) setError(err.message || 'Failed to load lists')
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }

  // Show a change to one list's items now, then save it.
  function editItems(list, change, save, failed) {
    edits.current += 1
    setError(null)
    setLists(prev => prev.map(l => (l.id === list.id ? { ...l, items: change(l.items || []) } : l)))
    saves.current = saves.current.then(save).then(
      () => { onListsChanged?.() },
      err => {
        setError(`${failed}: ${err.message || 'please try again'}`)
        refresh() // back to what is really saved
      },
    )
  }

  function handleQuantity(list, item, quantity) {
    editItems(
      list,
      items => items.map(i => (i.id === item.id ? { ...i, quantity } : i)),
      () => updateListItemQuantity(item.id, quantity),
      `The quantity of ${item.asset?.name} was not saved`,
    )
  }

  function handleReorder(list, ids) {
    const place = new Map(ids.map((id, i) => [id, i]))
    editItems(
      list,
      items => [...items].sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity)),
      () => reorderListItems(list.id, ids),
      'The new order was not saved',
    )
  }

  async function handleCreate() {
    if (!creatingName.trim()) return
    setCreating(true)
    setError(null)
    try {
      await createAssetList({ name: creatingName, listType, assignedTo: technician.id, assetIds: [] })
      setCreatingName('')
      await refresh()
    } catch (err) {
      setError(err.message || 'Failed to create list')
    } finally {
      setCreating(false)
    }
  }

  if (loading) return <p className="text-sm text-gray-400">Loading…</p>

  const searchWords = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shownLists = searchWords.length
    ? lists.filter(l => (l.items || []).some(i => matchesSearch(i, searchWords)))
    : lists
  const searchLabel = listType === 'tools' ? 'Search tools…' : 'Search inventory items…'

  return (
    <div className="space-y-3">
      {lists.some(l => l.items?.length) && (
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)}
            placeholder={searchLabel} aria-label={searchLabel} className={`w-full ${inputCls} !pl-9`} />
        </div>
      )}
      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
      {notice && (
        <div className="bg-green-50 border border-green-200 text-green-800 text-sm px-4 py-3 rounded-lg flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-green-700 shrink-0" aria-label="Dismiss">✕</button>
        </div>
      )}

      {searchWords.length > 0 && shownLists.length === 0 && (
        <p className="text-sm text-gray-400 text-center py-6">No items match "{search.trim()}"</p>
      )}

      {shownLists.map(list => (
        <ListCard key={list.id} list={list} technicians={technicians} categories={categories} adminProfile={adminProfile} recallByAssetId={recallByAssetId} onChanged={refresh} onNotice={setNotice}
          searchWords={searchWords} onQuantity={handleQuantity} onReorder={handleReorder} />
      ))}

      <div className="bg-white rounded-xl border border-dashed border-gray-300 p-4 flex gap-2">
        <input value={creatingName} onChange={e => setCreatingName(e.target.value)}
          placeholder={`New ${listType} list name…`} className={`flex-1 ${inputCls}`} />
        <button disabled={creating || !creatingName.trim()} onClick={handleCreate}
          className="px-3 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg disabled:opacity-50">
          + New list
        </button>
      </div>
    </div>
  )
}

export default function TechnicianAssetsPanel({ technician, technicians, adminProfile, onBack, initialSubTab = 'tools' }) {
  const [subTab, setSubTab] = useState(['tools', 'inventory', 'vehicle', 'toolcheck'].includes(initialSubTab) ? initialSubTab : 'tools')
  const [totalLiability, setTotalLiability] = useState(null)
  const { categories } = useAssetCategories()

  async function refreshTotalLiability() {
    try {
      const lists = await fetchAssetLists(undefined, technician.id)
      const total = lists.reduce((s, list) =>
        s + (list.items || []).reduce((s2, i) => s2 + Number(i.asset?.value || 0) * (i.quantity ?? 1), 0), 0)
      setTotalLiability(total)
    } catch {
      // leave previous total in place
    }
  }

  useEffect(() => { refreshTotalLiability() }, [technician.id])

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <button onClick={onBack} className="text-sm text-blue-600 font-medium">← All technicians</button>
        <h2 className="text-sm font-bold text-gray-900">{technician.full_name}</h2>
        <span className="text-xs font-medium text-gray-500 bg-gray-100 px-2 py-1 rounded-full">
          Total liability: {totalLiability === null ? '…' : formatCurrency(totalLiability)}
        </span>
      </div>

      <div className="flex gap-1 border-b border-gray-200 mb-3 overflow-x-auto overflow-y-hidden">
        {[{ key: 'tools', label: 'Tools' }, { key: 'inventory', label: 'Inventory' }, { key: 'toolcheck', label: 'Tool check' }, { key: 'vehicle', label: 'Vehicle' }].map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${subTab === t.key ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'vehicle' ? (
        <DriverVehiclePanel person={technician} />
      ) : subTab === 'toolcheck' ? (
        <PersonToolChecksPanel person={technician} onOpenTools={() => setSubTab('tools')} />
      ) : (
        <ListTypeTab technician={technician} listType={subTab} technicians={technicians} categories={categories} adminProfile={adminProfile} onListsChanged={refreshTotalLiability} />
      )}
    </div>
  )
}
