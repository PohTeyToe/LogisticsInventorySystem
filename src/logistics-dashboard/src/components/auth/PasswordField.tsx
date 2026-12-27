import { useId, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import field from '../shared/FormField.module.css';
import styles from './PassPage.module.css';

/** A password that can be shown while it is typed. */
export default function PasswordField({ label, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className={field.field}>
      <label className={field.label} htmlFor={id}>{label}</label>
      <div className={styles.password}>
        <input id={id} type={shown ? 'text' : 'password'} className={`${field.input} ${error ? field.error : ''}`} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}error` : undefined} {...props} />
        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={18} /> : <Eye size={18} />}</button>
      </div>
      {error && <span id={`${id}error`} className={field.errorText}>{error}</span>}
    </div>
  );
}
