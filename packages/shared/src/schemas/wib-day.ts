import { z } from 'zod';

export const WIB_DAY_MESSAGE = 'Enter a date from 2000 to 2100.';

/** A calendar day in WIB that exists (NFR-14), as a filter of a page or an export takes it. */
export const WibDaySchema = z.iso
  .date({ error: WIB_DAY_MESSAGE, abort: true })
  .refine((value) => value >= '2000-01-01' && value <= '2100-12-31', { error: WIB_DAY_MESSAGE });
