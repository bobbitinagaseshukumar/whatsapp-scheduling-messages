// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

export interface CountryCallingRule {
  minSubscriberDigits: number;
  maxSubscriberDigits: number;
}

// Strict calling-code rules for 1- and 2-digit primary ITU-T prefixes plus common 3-digit prefixes.
const CALLING_CODE_RULES: Record<string, CountryCallingRule> = {
  // 1-digit codes
  '1': { minSubscriberDigits: 10, maxSubscriberDigits: 10 }, // US / Canada / NANP
  '7': { minSubscriberDigits: 10, maxSubscriberDigits: 10 }, // Russia / Kazakhstan

  // 2-digit codes
  '20': { minSubscriberDigits: 9, maxSubscriberDigits: 10 },
  '27': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '30': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '31': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '32': { minSubscriberDigits: 8, maxSubscriberDigits: 9 },
  '33': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '34': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '36': { minSubscriberDigits: 8, maxSubscriberDigits: 9 },
  '39': { minSubscriberDigits: 8, maxSubscriberDigits: 11 },
  '40': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '41': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '43': { minSubscriberDigits: 7, maxSubscriberDigits: 13 },
  '44': { minSubscriberDigits: 9, maxSubscriberDigits: 10 },
  '45': { minSubscriberDigits: 8, maxSubscriberDigits: 8 },
  '46': { minSubscriberDigits: 7, maxSubscriberDigits: 10 },
  '47': { minSubscriberDigits: 8, maxSubscriberDigits: 8 },
  '48': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '49': { minSubscriberDigits: 7, maxSubscriberDigits: 12 },
  '51': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '52': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '53': { minSubscriberDigits: 8, maxSubscriberDigits: 8 },
  '54': { minSubscriberDigits: 10, maxSubscriberDigits: 11 },
  '55': { minSubscriberDigits: 10, maxSubscriberDigits: 11 },
  '56': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '57': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '58': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '60': { minSubscriberDigits: 8, maxSubscriberDigits: 10 },
  '61': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '62': { minSubscriberDigits: 8, maxSubscriberDigits: 12 },
  '63': { minSubscriberDigits: 9, maxSubscriberDigits: 10 },
  '64': { minSubscriberDigits: 8, maxSubscriberDigits: 10 },
  '65': { minSubscriberDigits: 8, maxSubscriberDigits: 8 },
  '66': { minSubscriberDigits: 8, maxSubscriberDigits: 9 },
  '81': { minSubscriberDigits: 9, maxSubscriberDigits: 10 },
  '82': { minSubscriberDigits: 8, maxSubscriberDigits: 11 },
  '84': { minSubscriberDigits: 8, maxSubscriberDigits: 10 },
  '86': { minSubscriberDigits: 10, maxSubscriberDigits: 11 },
  '90': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '91': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
  '92': { minSubscriberDigits: 9, maxSubscriberDigits: 10 },
  '93': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '94': { minSubscriberDigits: 9, maxSubscriberDigits: 9 },
  '95': { minSubscriberDigits: 7, maxSubscriberDigits: 10 },
  '98': { minSubscriberDigits: 10, maxSubscriberDigits: 10 },
};

// Assigned 3-digit ITU-T country calling code prefixes
const VALID_THREE_DIGIT_PREFIXES = new Set([
  '211',
  '212',
  '213',
  '216',
  '218',
  '220',
  '221',
  '222',
  '223',
  '224',
  '225',
  '226',
  '227',
  '228',
  '229',
  '230',
  '231',
  '232',
  '233',
  '234',
  '235',
  '236',
  '237',
  '238',
  '239',
  '240',
  '241',
  '242',
  '243',
  '244',
  '245',
  '246',
  '247',
  '248',
  '249',
  '250',
  '251',
  '252',
  '253',
  '254',
  '255',
  '256',
  '257',
  '258',
  '260',
  '261',
  '262',
  '263',
  '264',
  '265',
  '266',
  '267',
  '268',
  '269',
  '290',
  '291',
  '297',
  '298',
  '299',
  '350',
  '351',
  '352',
  '353',
  '354',
  '355',
  '356',
  '357',
  '358',
  '359',
  '370',
  '371',
  '372',
  '373',
  '374',
  '375',
  '376',
  '377',
  '378',
  '380',
  '381',
  '382',
  '383',
  '385',
  '386',
  '387',
  '389',
  '420',
  '421',
  '423',
  '500',
  '501',
  '502',
  '503',
  '504',
  '505',
  '506',
  '507',
  '508',
  '509',
  '590',
  '591',
  '592',
  '593',
  '594',
  '595',
  '596',
  '597',
  '598',
  '599',
  '670',
  '672',
  '673',
  '674',
  '675',
  '676',
  '677',
  '678',
  '679',
  '680',
  '681',
  '682',
  '683',
  '685',
  '686',
  '687',
  '688',
  '689',
  '690',
  '691',
  '692',
  '850',
  '852',
  '853',
  '855',
  '856',
  '880',
  '886',
  '960',
  '961',
  '962',
  '963',
  '964',
  '965',
  '966',
  '967',
  '968',
  '970',
  '971',
  '972',
  '973',
  '974',
  '975',
  '976',
  '977',
  '992',
  '993',
  '994',
  '995',
  '996',
  '998',
]);

export type PhoneNormalizationResult =
  | {
      valid: true;
      e164: string;
      countryCode: string;
      nationalNumber: string;
    }
  | {
      valid: false;
      error: string;
    };

export function normalizePhoneToE164(
  rawInput: string,
  defaultCountryCode?: string | null,
): PhoneNormalizationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Phone number is required.' };
  }

  // Strip common formatting punctuation only; reject letters or unexpected formula symbols
  const compact = trimmed.replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(compact)) {
    return {
      valid: false,
      error: 'Phone number may contain only digits, formatting punctuation, and a leading +.',
    };
  }

  let candidate: string;
  if (compact.startsWith('+')) {
    candidate = compact;
  } else if (compact.startsWith('00') && compact.length > 4) {
    candidate = `+${compact.slice(2)}`;
  } else if (defaultCountryCode && defaultCountryCode.trim().length > 0) {
    const cleanCodeDigits = defaultCountryCode.trim().replace(/[^\d]/g, '');
    if (!cleanCodeDigits || cleanCodeDigits.startsWith('0')) {
      return { valid: false, error: 'Invalid default country calling code.' };
    }
    const localDigits = compact.replace(/^0+/, '');
    if (!localDigits) {
      return { valid: false, error: 'Phone number digits cannot be all zeros.' };
    }
    candidate = `+${cleanCodeDigits}${localDigits}`;
  } else {
    return {
      valid: false,
      error:
        'Include an international country calling code starting with + (e.g., +14155552671) or select a country code.',
    };
  }

  const digits = candidate.slice(1);
  if (!/^[1-9]\d{6,14}$/.test(digits)) {
    return {
      valid: false,
      error: 'International E.164 phone numbers must contain 7 to 15 digits after +.',
    };
  }

  let callingCode: string | null = null;
  let rule: CountryCallingRule | null = null;

  const prefix1 = digits.slice(0, 1);
  const prefix2 = digits.slice(0, 2);
  const prefix3 = digits.slice(0, 3);

  if (CALLING_CODE_RULES[prefix1]) {
    callingCode = prefix1;
    rule = CALLING_CODE_RULES[prefix1]!;
  } else if (CALLING_CODE_RULES[prefix2]) {
    callingCode = prefix2;
    rule = CALLING_CODE_RULES[prefix2]!;
  } else if (VALID_THREE_DIGIT_PREFIXES.has(prefix3)) {
    callingCode = prefix3;
    rule = { minSubscriberDigits: 6, maxSubscriberDigits: 11 };
  }

  if (!callingCode || !rule) {
    return {
      valid: false,
      error: 'Unrecognized international country calling code.',
    };
  }

  const subscriber = digits.slice(callingCode.length);
  if (
    subscriber.length < rule.minSubscriberDigits ||
    subscriber.length > rule.maxSubscriberDigits
  ) {
    return {
      valid: false,
      error: `Invalid subscriber number length for country code +${callingCode}.`,
    };
  }

  // Country-specific structural sanity checks
  if (callingCode === '1' && !/^[2-9]\d{2}[2-9]\d{6}$/.test(subscriber)) {
    return {
      valid: false,
      error: 'Invalid +1 (NANP) area or exchange code.',
    };
  }
  if (callingCode === '91' && !/^[6-9]\d{9}$/.test(subscriber)) {
    return {
      valid: false,
      error: 'Invalid +91 mobile number (must be 10 digits starting with 6-9).',
    };
  }

  // Reject dummy repeated zero strings like +440000000000
  if (/^0+$/.test(subscriber)) {
    return {
      valid: false,
      error: 'Subscriber number cannot be all zeros.',
    };
  }

  return {
    valid: true,
    e164: `+${digits}`,
    countryCode: `+${callingCode}`,
    nationalNumber: subscriber,
  };
}
