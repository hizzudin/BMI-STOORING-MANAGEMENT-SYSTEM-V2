import { StockCardQuerySchema } from '@bmi/shared';

/** Each end is a day, '' for an open end, or IMPOSSIBLE. */
export interface Period {
  from: string;
  to: string;
}

/**
 * A date that does not exist (31/11) or is not complete: the browser shows what was typed but gives the
 * field no value. It must not pass as an open end, so it is kept as a text that the schema refuses.
 */
const IMPOSSIBLE = 'impossible';

/** Only the ends that are set, as a query. */
export const periodQuery = ({ from, to }: Period) => ({
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

/** The sentence that refuses this period, or null. */
export const periodRefusal = (period: Period): string | null =>
  StockCardQuerySchema.safeParse(periodQuery(period)).error?.issues[0]?.message ?? null;

/** From and To of a stock card; an empty date leaves that end open (DEC-180 (4)). */
export function PeriodFields({
  period,
  onChange,
}: {
  period: Period;
  onChange: (period: Period) => void;
}) {
  return (['from', 'to'] as const).map((end) => {
    const label = end === 'from' ? 'From' : 'To';
    const read = ({ value, validity }: HTMLInputElement) => {
      const next = value || (validity.badInput ? IMPOSSIBLE : '');
      if (next !== period[end]) onChange({ ...period, [end]: next });
    };
    return (
      <label key={end} className="date-filter">
        <span className="small muted">{label}</span>
        <input
          type="date"
          className="input auto"
          aria-label={label}
          value={period[end] === IMPOSSIBLE ? '' : period[end]}
          onChange={(event) => read(event.target)}
          // An impossible date in a field that had none sends no change: look when it is left or entered.
          onBlur={(event) => read(event.target)}
          onKeyDown={(event) => event.key === 'Enter' && read(event.currentTarget)}
        />
      </label>
    );
  });
}
