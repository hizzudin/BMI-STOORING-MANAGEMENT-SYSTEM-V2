import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_ROLES,
  AccountRequestSchema,
  AccountUpdateRequestSchema,
  MoveSystemAdminRequestSchema,
  NipSchema,
} from './accounts.js';

const issue = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('REQ-IAM-002 account requests', () => {
  it('BR-14 the account form offers every role but System Admin', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('System_Admin');
    expect(ASSIGNABLE_ROLES).toHaveLength(9);
  });

  it('REQ-IAM-002 a new account needs a name, a NIP, a valid email and one assignable role', () => {
    const parsed = AccountRequestSchema.safeParse({
      name: ' Dewi ',
      nip: ' 10001 ',
      email: ' Dewi@BMI.co.id ',
      role: 'Mechanic',
    });
    expect(parsed.data).toEqual({
      name: 'Dewi',
      nip: '10001',
      email: 'dewi@bmi.co.id',
      role: 'Mechanic',
    });
    expect(
      issue(
        AccountRequestSchema.safeParse({ name: '', nip: '10001', email: 'a@b.co', role: 'GM' }),
      ),
    ).toBe('Enter a name.');
    expect(
      issue(
        AccountRequestSchema.safeParse({
          name: 'A',
          nip: '10001',
          email: 'not-an-email',
          role: 'GM',
        }),
      ),
    ).toBe('Enter a valid email address.');
    expect(
      AccountRequestSchema.safeParse({
        name: 'A',
        nip: '10001',
        email: 'a@b.co',
        role: 'System_Admin',
      }).success,
    ).toBe(false);
  });

  it('AC-IAM-004 RL-1 a request carries exactly one role', () => {
    expect(
      AccountRequestSchema.safeParse({
        name: 'A',
        nip: '10001',
        email: 'a@b.co',
        role: ['Planner', 'GM'],
      }).success,
    ).toBe(false);
  });

  it('BR-14 an edit may carry the current System Admin role so the holder stays editable', () => {
    expect(
      AccountUpdateRequestSchema.safeParse({
        name: 'Y',
        nip: '10001',
        email: 'y@b.co',
        role: 'System_Admin',
      }).success,
    ).toBe(true);
  });

  it('REQ-IAM-004 a move needs an account and a reason', () => {
    expect(
      MoveSystemAdminRequestSchema.safeParse({ toUserId: 3, reason: 'Moves office' }).success,
    ).toBe(true);
    expect(issue(MoveSystemAdminRequestSchema.safeParse({ toUserId: 3, reason: '   ' }))).toBe(
      'Give a reason.',
    );
  });
});

describe('DEC-172 the NIP, the unique cap identity', () => {
  it('DEC-172 a NIP is 1-20 letters or digits and trims', () => {
    expect(NipSchema.parse(' 10001 ')).toBe('10001');
    expect(NipSchema.parse('AB12')).toBe('AB12');
    expect(NipSchema.safeParse('A-1').success).toBe(false);
    expect(NipSchema.safeParse('x'.repeat(21)).success).toBe(false);
  });

  it('DEC-172 a blank NIP names the sentence', () => {
    expect(issue(NipSchema.safeParse('   '))).toBe('Enter a NIP.');
    expect(issue(NipSchema.safeParse('A-1'))).toBe('A NIP has 1 to 20 letters or digits.');
  });

  it('DEC-172 both the create and the edit request require the NIP', () => {
    expect(AccountRequestSchema.safeParse({ name: 'A', email: 'a@b.co', role: 'GM' }).success).toBe(
      false,
    );
    expect(
      AccountUpdateRequestSchema.safeParse({ name: 'A', email: 'a@b.co', role: 'GM' }).success,
    ).toBe(false);
  });
});
