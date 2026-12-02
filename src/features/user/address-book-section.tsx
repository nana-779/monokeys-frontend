'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ClearInputButton } from '@/components/common/clear-input-button'
import { getCurrentUser } from '@/features/auth/api'
import {
  createMyAddress,
  deleteMyAddress,
  getMyAddresses,
  setDefaultMyAddress,
  updateMyAddress,
  type SavedAddress,
} from '@/features/user/api'
import { loadPostcode, postcodeError } from '@/features/user/postcode'
import { ApiRequestError } from '@/lib/api-client'

const cardClass = 'space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-9'
const inputClass =
  'mt-2 h-12 w-full rounded-md border border-zinc-300 bg-white px-4 text-sm outline-none transition placeholder:text-zinc-400 focus:border-zinc-950 focus:ring-2 focus:ring-zinc-950/5'
const primaryButton =
  'h-11 cursor-pointer rounded-md bg-zinc-950 px-4 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50'
const outlineButton =
  'h-12 shrink-0 cursor-pointer rounded-md border border-zinc-300 px-4 text-sm font-medium transition hover:border-zinc-950 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60'
const smallButton =
  'cursor-pointer rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:border-zinc-950 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-40'
const dialogClass =
  'm-auto w-[min(92%,480px)] rounded-xl border border-zinc-200 bg-white p-6 shadow-xl backdrop:bg-black/50'

const phonePattern = /^010[0-9]{8}$/
const postalPattern = /^[0-9]{5}$/

type AddressDraft = {
  addressAlias: string
  recipientName: string
  recipientPhone: string
  postalCode: string
  roadAddress: string
  detailAddress: string
  isDefault: boolean
}

const emptyDraft: AddressDraft = {
  addressAlias: '',
  recipientName: '',
  recipientPhone: '',
  postalCode: '',
  roadAddress: '',
  detailAddress: '',
  isDefault: false,
}

function formatPhone(digits: string) {
  const only = digits.replace(/[^0-9]/g, '').slice(0, 11)
  return [only.slice(0, 3), only.slice(3, 7), only.slice(7, 11)].filter(Boolean).join('-')
}

function validateDraft(draft: AddressDraft) {
  if (!draft.addressAlias.trim()) return '배송지 별칭을 입력해 주세요. (예: 집, 회사)'
  if (draft.addressAlias.trim().length > 50) return '배송지 별칭은 50자 이하로 입력해 주세요.'
  if (!draft.recipientName.trim()) return '받는 분 이름을 입력해 주세요.'
  if (draft.recipientName.trim().length > 50) return '받는 분 이름은 50자 이하로 입력해 주세요.'
  if (!phonePattern.test(draft.recipientPhone)) return '010으로 시작하는 11자리 연락처를 입력해 주세요.'
  if (!postalPattern.test(draft.postalCode) || !draft.roadAddress.trim()) {
    return '주소 검색으로 배송지를 선택해 주세요.'
  }
  if (!draft.detailAddress.trim()) return '상세 주소를 입력해 주세요.'
  if (draft.roadAddress.length > 255 || draft.detailAddress.trim().length > 255) {
    return '주소는 255자 이하로 입력해 주세요.'
  }
  return ''
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError && error.status === 401) {
    return '로그인 정보를 다시 확인해 주세요.'
  }
  return error instanceof Error && error.message ? error.message : fallback
}

/** 마이페이지 회원정보 수정 화면에서 다중 배송지 조회·추가·수정·삭제를 관리합니다. */
export function AddressBookSection() {
  const [addresses, setAddresses] = useState<SavedAddress[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [formMode, setFormMode] = useState<'closed' | 'create' | { editId: number }>('closed')
  const [draft, setDraft] = useState<AddressDraft>(emptyDraft)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [postcodeMessage, setPostcodeMessage] = useState('')

  const postcodeDialog = useRef<HTMLDialogElement>(null)
  const postcodeHost = useRef<HTMLDivElement>(null)
  const detailInput = useRef<HTMLInputElement>(null)
  const postcodeSession = useRef<symbol | null>(null)
  const myContactRef = useRef<{ name: string; phone: string } | null>(null)

  const loadAddresses = useCallback(async () => {
    try {
      const list = await getMyAddresses()
      setAddresses(list)
    } catch (error) {
      setMessage({ type: 'error', text: errorMessage(error, '배송지 목록을 불러오지 못했습니다.') })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAddresses()
    // '내 정보로 자동 입력' 버튼 클릭 시 API 대기 없이 즉시 채우기 위해 미리 메모리에 캐싱합니다.
    void getCurrentUser()
      .then(({ user }) => {
        if (!user) return
        myContactRef.current = {
          name: (user.name ?? '').trim(),
          phone: (user.phone ?? '').replace(/[^0-9]/g, '').slice(0, 11),
        }
      })
      .catch(() => {
        // 버튼 클릭 시 다시 조회합니다.
      })
  }, [loadAddresses])

  function closeAddressSearch() {
    postcodeSession.current = null
    setPostcodeMessage('')
    postcodeHost.current?.replaceChildren()
    postcodeDialog.current?.close()
  }

  async function searchAddress() {
    const dialog = postcodeDialog.current
    const host = postcodeHost.current
    if (!dialog || !host) return

    const sessionToken = Symbol()
    postcodeSession.current = sessionToken
    const isCurrent = () => postcodeSession.current === sessionToken

    setPostcodeMessage('주소 검색을 불러오는 중입니다.')
    host.replaceChildren()
    dialog.showModal()

    try {
      const Postcode = await loadPostcode()
      if (!isCurrent()) return
      setPostcodeMessage('')
      new Postcode({
        width: '100%',
        height: '100%',
        minWidth: 240,
        oncomplete({ zonecode, roadAddress }) {
          if (!isCurrent()) return
          if (!zonecode || !roadAddress) {
            setPostcodeMessage('도로명 주소가 포함된 검색 결과를 선택해 주세요.')
            return
          }
          setDraft((prev) => ({
            ...prev,
            postalCode: zonecode,
            roadAddress,
            detailAddress: '',
          }))
          setMessage(null)
          closeAddressSearch()
          detailInput.current?.focus()
        },
      }).embed(host, { autoClose: false })
    } catch {
      if (!isCurrent()) return
      setPostcodeMessage(postcodeError)
    }
  }

  function openCreateForm() {
    setMessage(null)
    setDraft({
      ...emptyDraft,
      isDefault: addresses.length === 0,
    })
    setFormMode('create')
  }

  function openEditForm(item: SavedAddress) {
    setMessage(null)
    setDraft({
      addressAlias: item.addressAlias,
      recipientName: item.recipientName,
      recipientPhone: item.recipientPhone.replace(/[^0-9]/g, ''),
      postalCode: item.postalCode,
      roadAddress: item.roadAddress,
      detailAddress: item.detailAddress,
      isDefault: item.isDefault,
    })
    setFormMode({ editId: item.addressId })
  }

  function cancelForm() {
    setFormMode('closed')
    setDraft(emptyDraft)
  }

  async function applyMyContact() {
    let contact = myContactRef.current
    if (!contact) {
      try {
        const { user } = await getCurrentUser()
        if (user) {
          contact = {
            name: (user.name ?? '').trim(),
            phone: (user.phone ?? '').replace(/[^0-9]/g, '').slice(0, 11),
          }
          myContactRef.current = contact
        }
      } catch (error) {
        setMessage({ type: 'error', text: errorMessage(error, '회원 정보를 불러오지 못했습니다.') })
        return
      }
    }

    if (!contact || (!contact.name && !contact.phone)) {
      setMessage({ type: 'error', text: '불러올 회원 이름·연락처 정보가 없습니다.' })
      return
    }
    setMessage(null)
    setDraft((prev) => ({
      ...prev,
      recipientName: contact.name || prev.recipientName,
      recipientPhone: contact.phone || prev.recipientPhone,
    }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return

    const validationError = validateDraft(draft)
    if (validationError) {
      setMessage({ type: 'error', text: validationError })
      return
    }

    setSubmitting(true)
    setMessage(null)
    const payload = {
      addressAlias: draft.addressAlias.trim(),
      recipientName: draft.recipientName.trim(),
      recipientPhone: draft.recipientPhone,
      postalCode: draft.postalCode,
      roadAddress: draft.roadAddress.trim(),
      detailAddress: draft.detailAddress.trim(),
      isDefault: draft.isDefault,
    }

    try {
      if (formMode === 'create') {
        await createMyAddress(payload)
        setMessage({ type: 'success', text: '새 배송지가 등록되었습니다.' })
      } else if (typeof formMode === 'object') {
        await updateMyAddress(formMode.editId, payload)
        setMessage({ type: 'success', text: '배송지가 수정되었습니다.' })
      }
      setFormMode('closed')
      setDraft(emptyDraft)
      await loadAddresses()
    } catch (error) {
      setMessage({ type: 'error', text: errorMessage(error, '배송지를 저장하지 못했습니다.') })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSetDefault(addressId: number) {
    if (busyId !== null) return
    setBusyId(addressId)
    setMessage(null)
    try {
      await setDefaultMyAddress(addressId)
      await loadAddresses()
      setMessage({ type: 'success', text: '기본 배송지가 변경되었습니다.' })
    } catch (error) {
      setMessage({ type: 'error', text: errorMessage(error, '기본 배송지를 변경하지 못했습니다.') })
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(address: SavedAddress) {
    if (busyId !== null) return
    if (addresses.length <= 1) {
      setMessage({ type: 'error', text: '최소 1개의 배송지는 유지되어야 합니다.' })
      return
    }
    if (!window.confirm(`"${address.addressAlias}" 배송지를 삭제하시겠습니까?`)) {
      return
    }

    setBusyId(address.addressId)
    setMessage(null)
    try {
      await deleteMyAddress(address.addressId)
      if (typeof formMode === 'object' && formMode.editId === address.addressId) {
        cancelForm()
      }
      await loadAddresses()
      setMessage({ type: 'success', text: '배송지가 삭제되었습니다.' })
    } catch (error) {
      setMessage({ type: 'error', text: errorMessage(error, '배송지를 삭제하지 못했습니다.') })
    } finally {
      setBusyId(null)
    }
  }

  const isEditing = typeof formMode === 'object'
  const editingTarget = isEditing
    ? addresses.find((a) => a.addressId === formMode.editId)
    : undefined

  return (
    <>
      <section className={cardClass} aria-label="배송지 관리">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-medium">배송지 관리</h2>
            <p className="mt-1 text-xs text-zinc-500">
              배송지를 추가·수정하거나 2개 이상 등록된 경우 삭제할 수 있습니다. (최대 10개)
            </p>
          </div>
          {formMode === 'closed' && addresses.length < 10 && (
            <button
              className="h-10 cursor-pointer rounded-md border border-zinc-950 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-950 hover:text-white"
              onClick={openCreateForm}
              type="button"
            >
              + 새 배송지 추가
            </button>
          )}
        </div>

        {message && (
          <p
            role={message.type === 'error' ? 'alert' : 'status'}
            className={`rounded-md px-4 py-3 text-sm leading-6 ${
              message.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-800'
            }`}
          >
            {message.text}
          </p>
        )}

        {formMode !== 'closed' && (
          <form
            className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 sm:p-5"
            noValidate
            onSubmit={handleSubmit}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900">
                {formMode === 'create' ? '새 배송지 추가' : '배송지 수정'}
              </h3>
              <button
                className="cursor-pointer text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-950"
                onClick={cancelForm}
                type="button"
              >
                취소
              </button>
            </div>

            <label className="block text-sm font-medium text-zinc-800">
              배송지 별칭
              <div className="relative mt-2">
                <input
                  className={`${inputClass} mt-0 pr-11`}
                  maxLength={50}
                  placeholder="예: 집, 회사, 부모님 댁"
                  value={draft.addressAlias}
                  onChange={(e) => setDraft((prev) => ({ ...prev, addressAlias: e.target.value }))}
                />
                {draft.addressAlias && (
                  <ClearInputButton
                    label="배송지 별칭 지우기"
                    onClick={() => setDraft((prev) => ({ ...prev, addressAlias: '' }))}
                  />
                )}
              </div>
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-600">수령인 정보</span>
                <button
                  className="cursor-pointer rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-950 hover:text-zinc-950"
                  onClick={() => void applyMyContact()}
                  type="button"
                >
                  내 정보로 자동 입력
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-zinc-800">
                  받는 분
                  <div className="relative mt-2">
                    <input
                      className={`${inputClass} mt-0 pr-11`}
                      maxLength={50}
                      placeholder="수령인 이름"
                      value={draft.recipientName}
                      onChange={(e) => setDraft((prev) => ({ ...prev, recipientName: e.target.value }))}
                    />
                    {draft.recipientName && (
                      <ClearInputButton
                        label="받는 분 지우기"
                        onClick={() => setDraft((prev) => ({ ...prev, recipientName: '' }))}
                      />
                    )}
                  </div>
                </label>

                <label className="block text-sm font-medium text-zinc-800">
                  연락처
                  <div className="relative mt-2">
                    <input
                      className={`${inputClass} mt-0 pr-11`}
                      inputMode="numeric"
                      placeholder="010-0000-0000"
                      value={formatPhone(draft.recipientPhone)}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          recipientPhone: e.target.value.replace(/[^0-9]/g, '').slice(0, 11),
                        }))
                      }
                    />
                    {draft.recipientPhone && (
                      <ClearInputButton
                        label="연락처 지우기"
                        onClick={() => setDraft((prev) => ({ ...prev, recipientPhone: '' }))}
                      />
                    )}
                  </div>
                </label>
              </div>
            </div>

            <fieldset className="space-y-2.5">
              <legend className="text-sm font-medium text-zinc-800">주소</legend>
              <div className="flex gap-2">
                <input
                  aria-label="우편번호"
                  className={`${inputClass} mt-0 max-w-36`}
                  placeholder="우편번호"
                  readOnly
                  value={draft.postalCode}
                />
                <button className={outlineButton} onClick={searchAddress} type="button">
                  주소 검색
                </button>
              </div>
              <input
                aria-label="기본 주소"
                className={`${inputClass} mt-0`}
                placeholder="도로명 주소"
                readOnly
                value={draft.roadAddress}
              />
              <div className="relative">
                <input
                  ref={detailInput}
                  aria-label="상세 주소"
                  className={`${inputClass} mt-0 pr-11`}
                  maxLength={255}
                  placeholder="상세 주소 (동·호수 등)"
                  value={draft.detailAddress}
                  onChange={(e) => setDraft((prev) => ({ ...prev, detailAddress: e.target.value }))}
                />
                {draft.detailAddress && (
                  <ClearInputButton
                    label="상세 주소 지우기"
                    onClick={() => setDraft((prev) => ({ ...prev, detailAddress: '' }))}
                  />
                )}
              </div>
            </fieldset>

            {(!isEditing || !editingTarget?.isDefault) && (
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-zinc-700">
                <input
                  checked={draft.isDefault}
                  className="h-4 w-4 cursor-pointer rounded border-zinc-300 accent-zinc-950"
                  disabled={addresses.length === 0}
                  onChange={(e) => setDraft((prev) => ({ ...prev, isDefault: e.target.checked }))}
                  type="checkbox"
                />
                <span>기본 배송지로 설정</span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button className={outlineButton} onClick={cancelForm} type="button">
                취소
              </button>
              <button className={primaryButton} disabled={submitting} type="submit">
                {submitting ? '저장 중…' : formMode === 'create' ? '배송지 등록' : '수정 저장'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="py-4 text-sm text-zinc-500">배송지 목록을 불러오는 중입니다…</p>
        ) : addresses.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 py-6 text-center text-sm text-zinc-500">
            등록된 배송지가 없습니다. 새 배송지를 추가해 주세요.
          </p>
        ) : (
          <ul className="max-h-96 space-y-3 overflow-y-auto pr-1">
            {addresses.map((item) => {
              const isBusy = busyId === item.addressId
              const canDelete = addresses.length > 1
              return (
                <li
                  key={item.addressId}
                  className={`rounded-lg border p-4 transition ${
                    item.isDefault ? 'border-zinc-900 bg-zinc-50/60' : 'border-zinc-200 bg-white'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-sm font-semibold text-zinc-950">
                          {item.addressAlias}
                        </span>
                        {item.isDefault && (
                          <span className="rounded bg-zinc-950 px-2 py-0.5 text-[10px] font-semibold text-white">
                            기본 배송지
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {!item.isDefault && (
                          <button
                            className={smallButton}
                            disabled={isBusy}
                            onClick={() => void handleSetDefault(item.addressId)}
                            type="button"
                          >
                            기본 배송지로 설정
                          </button>
                        )}
                        <button
                          className={smallButton}
                          disabled={isBusy}
                          onClick={() => openEditForm(item)}
                          type="button"
                        >
                          수정
                        </button>
                        <button
                          className={`${smallButton} ${
                            canDelete ? 'hover:border-red-600 hover:text-red-600' : ''
                          }`}
                          disabled={!canDelete || isBusy}
                          onClick={() => void handleDelete(item)}
                          title={canDelete ? '배송지 삭제' : '배송지가 2개 이상일 때만 삭제할 수 있습니다.'}
                          type="button"
                        >
                          삭제
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-zinc-600">
                      {item.recipientName} · {formatPhone(item.recipientPhone)}
                    </p>
                    <p className="text-sm text-zinc-800">
                      ({item.postalCode}) {item.roadAddress}
                    </p>
                    <p className="text-xs text-zinc-600">
                      {item.detailAddress}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <dialog
        aria-labelledby="address-book-postcode-title"
        className={dialogClass}
        ref={postcodeDialog}
        onCancel={(event) => {
          event.preventDefault()
          closeAddressSearch()
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xl font-medium" id="address-book-postcode-title">
            주소 검색
          </h2>
          <button className={outlineButton} onClick={closeAddressSearch} type="button">
            닫기
          </button>
        </div>
        {postcodeMessage && (
          <p className="text-sm text-zinc-700" role="status">
            {postcodeMessage}
          </p>
        )}
        <div className="h-[min(55vh,440px)]" ref={postcodeHost} />
      </dialog>
    </>
  )
}
