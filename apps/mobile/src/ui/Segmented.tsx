/**
 * One choice among a few, side by side: radios drawn as segments, so the phone reads them as a group and the arrows
 * move between them. Text too large for one line of them takes another.
 */
export function Segmented<T extends string>({ name, legend, options, value, onChange, fit = false, inset = false }: {
  name: string; legend: string; options: readonly { value: T; label: string; lang?: string }[]; value: T; onChange: (v: T) => void;
  /** At its natural width, on the left, rather than across the line (m0-langue.html, §1). */
  fit?: boolean;
  /** Inside a box, whose colour it would otherwise share. */
  inset?: boolean;
}) {
  return (
    <fieldset className={`m-0 min-w-0 border-0 p-0${fit ? ' self-start' : ''}`} data-fit={fit || undefined}>
      <legend className="sr-only">{legend}</legend>
      <div className={`${fit ? 'inline-flex max-w-full' : 'flex'} flex-wrap gap-[3px] rounded-[11px] ${inset ? 'bg-sidebar' : 'bg-surface'} p-[3px]`}>
        {options.map(o => (
          <label key={o.value} lang={o.lang} className={`relative flex min-h-11 cursor-pointer items-center justify-center rounded-[8px] ${fit ? 'px-3.5' : 'flex-1 px-2'} text-small text-muted transition-colors duration-100 has-[:checked]:bg-raised has-[:checked]:font-semibold has-[:checked]:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-info`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
