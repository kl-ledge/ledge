/** An on/off switch as the phone draws them (Réglages): a button with `role="switch"`, coral when on, 44 px tall to the touch. Measured in rem
 *  throughout, so it keeps its shape as the text grows. */
export function Switch({ on, label, disabled, onChange, describedBy }: { on: boolean; label: string; disabled?: boolean; onChange: (next: boolean) => void; describedBy?: string }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} aria-describedby={describedBy}
      onClick={() => onChange(!on)}
      className={`group relative h-11 w-[3.375rem] flex-none disabled:opacity-45`}
    >
      <span className={`absolute inset-x-0 inset-y-1.5 rounded-full transition-colors ${on ? 'bg-primary' : 'bg-input'}`} aria-hidden="true" />
      <span className={`absolute top-[.5625rem] left-[.1875rem] size-[1.625rem] rounded-full bg-white transition-transform ${on ? 'translate-x-[1.375rem]' : ''}`} aria-hidden="true" />
    </button>
  );
}
