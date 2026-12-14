import { checkProfile } from 'data/model';

const today = '2026-12-15';

describe('checkProfile (RT-93)', () => {
  it('cleans up a full profile and gives an Indian number its +91', () => {
    const { profile, errors } = checkProfile({
      name: '  Asha  ', email: ' asha@example.com ', phone: '098765 43210', birthDate: '1995-04-02', gender: 'Female',
      city: ' Lucknow ', tz: 'Asia/Kolkata', weightKg: '62.45', heightCm: '165', photo: 'data:image/jpeg;base64,AA'
    }, today);
    expect(errors).toEqual({});
    expect(profile).toEqual({
      name: 'Asha', email: 'asha@example.com', phone: '+919876543210', birthDate: '1995-04-02', gender: 'Female',
      city: 'Lucknow', tz: 'Asia/Kolkata', weightKg: 62.5, heightCm: 165, photo: 'data:image/jpeg;base64,AA'
    });
    expect(checkProfile({ name: 'A', phone: '+1 415-555-0100' }, today).profile.phone).toBe('+14155550100');
  });

  it('needs only a name, and leaves out what is empty', () => {
    expect(checkProfile({ name: 'A', email: '', phone: ' ', gender: 'Other' }, today)).toEqual({ profile: { name: 'A' }, errors: {} });
    expect(checkProfile({}, today).errors).toEqual({ name: 'Enter your name.' });
  });

  it('flags each wrong field', () => {
    const { errors } = checkProfile({
      name: 'A', email: 'asha@', phone: '12345', birthDate: '2026-12-16', weightKg: '19', heightCm: 'tall'
    }, today);
    expect(errors).toEqual({
      email: 'Enter an email like name@example.com.',
      phone: 'Enter a phone number with 10 digits, or with its country code.',
      birthDate: 'Pick a date of birth in the past.',
      weightKg: 'Enter a weight in kg between 20 and 300.',
      heightCm: 'Enter a height in cm between 50 and 250.'
    });
    expect(checkProfile({ name: 'A', birthDate: '1899-12-31' }, today).errors.birthDate).toBeTruthy();
    expect(checkProfile({ name: 'A', birthDate: today, weightKg: '300', heightCm: '50' }, today).errors).toEqual({});
  });
});
