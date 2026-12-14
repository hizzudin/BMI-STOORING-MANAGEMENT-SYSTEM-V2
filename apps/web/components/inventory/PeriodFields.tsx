export interface Period {
  from: string;
  to: string;
}

/** Only the ends that are set, as a query. */
export const periodQuery = ({ from, to }: Period) => ({
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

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
    return (
      <label key={end} className="date-filter">
        <span className="small muted">{label}</span>
        <input
          type="date"
          className="input auto"
          aria-label={label}
          value={period[end]}
          onChange={(event) => onChange({ ...period, [end]: event.target.value })}
        />
      </label>
    );
  });
}
