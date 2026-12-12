import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { getShopper, maskEmail, setShopper, subscribeShopper } from '../../services/memory/shopperStore';
import s from './ShopperBadge.module.scss';

interface Props {
  /** Sends the email to the assistant, which checks it with Shopify and saves it. */
  onSubmitEmail: (email: string) => void;
  disabled?: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Remember me" email entry, or who the bot is remembering on this device. */
export default function ShopperBadge({ onSubmitEmail, disabled }: Props) {
  const shopper = useSyncExternalStore(subscribeShopper, getShopper);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');

  if (shopper) {
    return (
      <span className={s.badge} title="Your preferences are remembered for this email">
        <span className={s.dot} aria-hidden="true" />
        Remembering {maskEmail(shopper.email)}
        <button type="button" className={s.link} onClick={() => setShopper(null)}>
          Not you?
        </button>
      </span>
    );
  }

  if (!open) {
    return (
      <button type="button" className={s.cta} onClick={() => setOpen(true)}>
        Remember me
      </button>
    );
  }

  const valid = EMAIL.test(email.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid || disabled) return;
    onSubmitEmail(email.trim());
    setEmail('');
    setOpen(false);
  };

  return (
    <form className={s.form} onSubmit={submit}>
      <label className={s.srOnly} htmlFor="shopper-email">
        Registered email
      </label>
      <input
        id="shopper-email"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="Your registered email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoFocus
      />
      <button type="submit" disabled={!valid || disabled}>
        Save
      </button>
      <button type="button" className={s.link} onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}
