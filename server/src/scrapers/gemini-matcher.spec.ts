import { GeminiMatcher } from './gemini-matcher';
import { CreateFacilityParams } from '../facilities/facilities.service';

jest.setTimeout(30000);

const createFacility = (
  overrides: Partial<CreateFacilityParams> = {},
): CreateFacilityParams => ({
  name: 'Test Gym',
  streetName: 'Zielona',
  streetNumber: '10',
  city: 'Warszawa',
  location: { lat: 52.2297, lng: 21.0122 },
  cards: [],
  description: '',
  district: '',
  email: '',
  fanpage: '',
  flatNumber: '',
  images: [],
  open24h: false,
  openHours: [],
  phone: '',
  postalCode: '',
  seasonal: false,
  serviceTypes: [],
  sources: [],
  website: '',
  filters: [],
  ...overrides,
});

describe('GeminiMatcher (real Gemini API)', () => {
  let matcher: GeminiMatcher;

  beforeAll(() => {
    if (!process.env.GEMINI_API_KEY) {
      throw new Error(
        'GEMINI_API_KEY environment variable must be set to run GeminiMatcher tests',
      );
    }
    matcher = new GeminiMatcher();
  });

  it('returns true for the same facility when one name includes the city', async () => {
    const f1 = createFacility({
      name: 'Test Gym Warszawa',
      streetName: 'Zielona',
      streetNumber: '10',
      city: 'Warszawa',
      location: { lat: 52.2297, lng: 21.0122 },
    });
    const f2 = createFacility({
      name: 'Test Gym',
      streetName: 'Zielona',
      streetNumber: '10',
      city: 'Warszawa',
      location: { lat: 52.2298, lng: 21.0123 },
    });

    const result = await matcher.areSameFacility(f1, f2);

    expect(result).toBe(true);
  });

  it('returns true for the same facility with minor address and metadata differences', async () => {
    const f1 = createFacility({
      name: 'Klub Fitness Energia',
      streetName: 'Marszałkowska',
      streetNumber: '45',
      postalCode: '00-648',
      city: 'Warszawa',
      phone: '+48 22 123 45 67',
      serviceTypes: ['Siłownia', 'Fitness'],
      location: { lat: 52.221, lng: 21.016 },
    });
    const f2 = createFacility({
      name: 'Energia',
      streetName: 'ul. Marszałkowska 45',
      streetNumber: '45',
      city: 'Warszawa',
      location: { lat: 52.2212, lng: 21.0162 },
    });

    const result = await matcher.areSameFacility(f1, f2);

    expect(result).toBe(true);
  });

  it('returns false for two different brands at the same address', async () => {
    const f1 = createFacility({
      name: 'Fitness Platinum',
      streetName: 'Targowa',
      streetNumber: '72',
      city: 'Warszawa',
      location: { lat: 52.2545, lng: 21.0355 },
    });
    const f2 = createFacility({
      name: 'CityFit',
      streetName: 'Targowa',
      streetNumber: '72',
      city: 'Warszawa',
      location: { lat: 52.2546, lng: 21.0356 },
    });

    const result = await matcher.areSameFacility(f1, f2);

    expect(result).toBe(false);
  });

  it('returns false for two different branches of the same chain at different addresses', async () => {
    const f1 = createFacility({
      name: 'Zdrofit Mokotów',
      streetName: 'Puławska',
      streetNumber: '15',
      city: 'Warszawa',
      district: 'Mokotów',
      location: { lat: 52.208, lng: 21.021 },
    });
    const f2 = createFacility({
      name: 'Zdrofit Śródmieście',
      streetName: 'Marszałkowska',
      streetNumber: '100',
      city: 'Warszawa',
      district: 'Śródmieście',
      location: { lat: 52.231, lng: 21.011 },
    });

    const result = await matcher.areSameFacility(f1, f2);

    expect(result).toBe(false);
  });
});
