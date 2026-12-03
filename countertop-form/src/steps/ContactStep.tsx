import { COUNTRIES } from '../../shared/countries';
import { CONTACT_METHOD_OPTIONS, ROLE_OPTIONS } from '../../shared/options';
import { Checkbox, ChoiceGroup, PhoneField, SelectField, TextAreaField, TextField } from '../components/fields';
import { StepHeader } from '../components/StepHeader';
import { useForm } from '../state/FormContext';

const COUNTRY_OPTIONS = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.code, label: c.name }));

export function ContactStep({ index }: { index: number }) {
  const { form, set, update } = useForm();
  const c = form.contact;
  return (
    <>
      <StepHeader
        index={index}
        intro="Tell us who you are and how to reach you. We only use these details to discuss your countertop requirements."
      />

      <h3 className="section-title">About you</h3>
      <div className="grid grid--2">
        <TextField path="contact.fullName" label="Full name" required autoComplete="name" placeholder="e.g. Priya Sharma" />
        <TextField path="contact.company" label="Company / studio name" optional autoComplete="organization" placeholder="If applicable" />
        <SelectField path="contact.role" label="Your role" optional options={ROLE_OPTIONS} placeholder="Select your role" />
        {c.role === 'other' && <TextField path="contact.roleOther" label="Please specify your role" required placeholder="e.g. Project manager" />}
      </div>

      <h3 className="section-title">How we can reach you</h3>
      <div className="grid grid--2">
        <PhoneField path="contact.mobile" label="Mobile number" required hint="Choose your country code, then enter the number." />
        <div className="field">
          <PhoneField path="contact.whatsapp" label="WhatsApp number" optional disabled={c.whatsappSameAsMobile} hint="Leave blank if you don't use WhatsApp." />
          <div style={{ marginTop: 10 }}>
            <Checkbox
              id="f-contact.whatsappSameAsMobile"
              checked={c.whatsappSameAsMobile}
              onChange={(v) => set('contact.whatsappSameAsMobile', v)}
            >
              Same as mobile number
            </Checkbox>
          </div>
        </div>
        <TextField path="contact.email" label="Email address" required type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" maxLength={254} />
        <ChoiceGroup
          path="contact.preferredContact"
          label="Preferred contact method"
          optional
          options={CONTACT_METHOD_OPTIONS}
          columns={3}
          allowDeselect
          className="span-all"
        />
      </div>

      <h3 className="section-title">Project location</h3>
      <div className="grid grid--2">
        <TextAreaField
          path="contact.address"
          label="Project address"
          required
          rows={2}
          placeholder="Building, street, area"
          maxLength={500}
          className="span-all"
        />
        <TextField path="contact.city" label="City" required autoComplete="address-level2" />
        <TextField path="contact.state" label="State / region" optional autoComplete="address-level1" />
        <SelectField
          path="contact.country"
          label="Country"
          required
          options={COUNTRY_OPTIONS}
          placeholder="Select country"
          onChange={(v) => update((f) => ({
            ...f,
            contact: {
              ...f.contact,
              country: v,
              mobile: f.contact.mobile.country ? f.contact.mobile : { ...f.contact.mobile, country: v },
              whatsapp: f.contact.whatsapp.country ? f.contact.whatsapp : { ...f.contact.whatsapp, country: v },
            },
          }))}
        />
      </div>
    </>
  );
}
