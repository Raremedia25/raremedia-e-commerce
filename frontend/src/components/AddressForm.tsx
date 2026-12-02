import type { Address } from '../types'
import type { MessageKey } from '../i18n/translations'
import { useT } from '../i18n/useT'
import { useStore } from '../context/StoreContext'
import { countries, rwandaProvinces } from '../data/locations'
import { isValidPhone } from '../lib/validation'
import { Field, SelectField } from './ui'

export type AddressErrors = Partial<Record<keyof Address, MessageKey>>

export const emptyAddress = (): Address => ({
  full_name: '', phone: '', country: 'RW', province: '', district: '', sector: '', cell: '', village: '',
  address_line: '', city: '', postal_code: '', delivery_instructions: '',
})

/** Same rules the database enforces, so problems are shown before submitting. */
export function validateAddress(address: Address): AddressErrors {
  const errors: AddressErrors = {}
  if (address.full_name.trim().length < 2) errors.full_name = 'required'
  if (!address.phone.trim()) errors.phone = 'required'
  else if (!isValidPhone(address.phone)) errors.phone = 'invalidPhone'
  if (!address.country) errors.country = 'required'
  if (address.country === 'RW') {
    if (!address.province) errors.province = 'required'
    if (!address.district) errors.district = 'required'
    if (!address.sector.trim()) errors.sector = 'required'
  } else {
    if (!address.address_line.trim()) errors.address_line = 'required'
    if (!address.city.trim()) errors.city = 'required'
  }
  return errors
}

/** One-line summary such as "Kimironko, Gasabo, Kigali City". */
export function addressSummary(address: Partial<Address>): string {
  const parts = address.country === 'RW' || !address.country
    ? [address.village, address.cell, address.sector, address.district, address.province]
    : [address.address_line, address.city, address.province, address.postal_code]
  return parts.filter(Boolean).join(', ')
}

export function AddressForm({ value, onChange, errors, idPrefix, showRecipient = true }: {
  value: Address
  onChange: (address: Address) => void
  errors: AddressErrors
  idPrefix: string
  /** Checkout collects the name and phone in its own contact section. */
  showRecipient?: boolean
}) {
  const t = useT()
  const { locale } = useStore()
  const set = (changes: Partial<Address>) => onChange({ ...value, ...changes })
  const error = (field: keyof Address) => (errors[field] ? t(errors[field]!) : undefined)
  const inRwanda = value.country === 'RW'
  const districts = rwandaProvinces.find((province) => province.value === value.province)?.districts ?? []

  return <div className="grid gap-4 sm:grid-cols-2">
    {showRecipient && <><Field id={`${idPrefix}-name`} label={t('recipientName')} value={value.full_name} error={error('full_name')}
      autoComplete="name" maxLength={120} onChange={(e) => set({ full_name: e.target.value })}/>
    <Field id={`${idPrefix}-phone`} label={t('recipientPhone')} value={value.phone} error={error('phone')} hint={t('phoneHint')}
      type="tel" inputMode="tel" autoComplete="tel" maxLength={20} onChange={(e) => set({ phone: e.target.value })}/></>}

    <SelectField id={`${idPrefix}-country`} label={t('country')} value={value.country} error={error('country')} autoComplete="country"
      className="sm:col-span-2"
      onChange={(country) => set({ country, province: '', district: '', sector: '', cell: '', village: '', address_line: '', city: '', postal_code: '' })}>
      {countries().map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
    </SelectField>

    {inRwanda ? <>
      <SelectField id={`${idPrefix}-province`} label={t('province')} value={value.province} error={error('province')}
        onChange={(province) => set({ province, district: '' })}>
        <option value="">{t('selectOption')}</option>
        {rwandaProvinces.map((province) => <option key={province.value} value={province.value}>{locale === 'rw' ? province.rw : province.value}</option>)}
      </SelectField>
      <SelectField id={`${idPrefix}-district`} label={t('district')} value={value.district} error={error('district')} disabled={!value.province}
        onChange={(district) => set({ district })}>
        <option value="">{t('selectOption')}</option>
        {districts.map((district) => <option key={district} value={district}>{district}</option>)}
      </SelectField>
      <Field id={`${idPrefix}-sector`} label={t('sector')} value={value.sector} error={error('sector')} maxLength={120}
        onChange={(e) => set({ sector: e.target.value })}/>
      <Field id={`${idPrefix}-cell`} label={t('cell')} optionalLabel={t('optional')} value={value.cell} maxLength={120}
        onChange={(e) => set({ cell: e.target.value })}/>
      <Field id={`${idPrefix}-village`} label={t('village')} optionalLabel={t('optional')} value={value.village} maxLength={120}
        className="sm:col-span-2" onChange={(e) => set({ village: e.target.value })}/>
    </> : <>
      <Field id={`${idPrefix}-line`} label={t('addressLine')} value={value.address_line} error={error('address_line')} maxLength={200}
        autoComplete="street-address" className="sm:col-span-2" onChange={(e) => set({ address_line: e.target.value })}/>
      <Field id={`${idPrefix}-city`} label={t('city')} value={value.city} error={error('city')} maxLength={120}
        autoComplete="address-level2" onChange={(e) => set({ city: e.target.value })}/>
      <Field id={`${idPrefix}-region`} label={t('stateRegion')} optionalLabel={t('optional')} value={value.province} maxLength={120}
        autoComplete="address-level1" onChange={(e) => set({ province: e.target.value })}/>
      <Field id={`${idPrefix}-postal`} label={t('postalCode')} optionalLabel={t('optional')} value={value.postal_code} maxLength={20}
        autoComplete="postal-code" className="sm:col-span-2" onChange={(e) => set({ postal_code: e.target.value })}/>
    </>}

    <div className="sm:col-span-2">
      <label htmlFor={`${idPrefix}-instructions`} className="field-label">{t('deliveryInstructions')} <span className="ml-1 font-medium text-slate-400">({t('optional')})</span></label>
      <textarea id={`${idPrefix}-instructions`} className="field-input" rows={3} maxLength={500} placeholder={t('deliveryInstructionsHint')}
        value={value.delivery_instructions} onChange={(e) => set({ delivery_instructions: e.target.value })}/>
    </div>
  </div>
}
