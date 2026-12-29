import { CreateFacilityParams } from 'src/facilities/facilities.service';
import { FacilityMatcher, GeminiMatcher } from './gemini-matcher';

export default class ProviderAggregator {
  private readonly matcher: FacilityMatcher;

  constructor(matcher: FacilityMatcher = GeminiMatcher.getInstance()) {
    this.matcher = matcher;
  }

  private combineUniqueElements<T>(first: T[], second: T[]) {
    return [...new Set([...first, ...second])];
  }

  combine(
    first: CreateFacilityParams,
    second: CreateFacilityParams,
  ): CreateFacilityParams {
    return {
      cards: [...first.cards, ...second.cards],
      city: first.city || second.city,
      description: first.description || second.description,
      district: first.district || second.district,
      email: first.email || second.email,
      fanpage: first.fanpage || second.fanpage,
      flatNumber: first.flatNumber || second.flatNumber,
      images: [...first.images, ...second.images],
      location: first.location,
      name: first.name,
      open24h: first.open24h || second.open24h,
      openHours: first.openHours.length ? first.openHours : second.openHours,
      phone: first.phone || second.phone,
      postalCode: first.postalCode || second.postalCode,
      seasonal: first.seasonal || second.seasonal,
      serviceTypes: this.combineUniqueElements(
        first.serviceTypes,
        second.serviceTypes,
      ),
      sources: [...first.sources, ...second.sources],
      streetName: first.streetName || second.streetName,
      streetNumber: first.streetNumber || second.streetNumber,
      website: first.website || second.website,
      filters: this.combineUniqueElements(first.filters, second.filters),
    };
  }

  private areLocationsClose(
    f1: CreateFacilityParams,
    f2: CreateFacilityParams,
  ): boolean {
    const lngDiff = Math.abs(f1.location.lng - f2.location.lng);
    const latDiff = Math.abs(f1.location.lat - f2.location.lat);

    // ~200 meters difference roughly (0.002 deg approx 220m lat)
    return lngDiff < 0.002 && latDiff < 0.002;
  }

  async combineTwoSets(
    first: CreateFacilityParams[],
    second: CreateFacilityParams[],
  ): Promise<CreateFacilityParams[]> {
    // Group first set by city for optimization
    const facilitiesByCity = new Map<string, CreateFacilityParams[]>();

    for (const item of first) {
      const cityKey = (item.city || 'unknown').toLowerCase();
      if (!facilitiesByCity.has(cityKey)) {
        facilitiesByCity.set(cityKey, []);
      }
      facilitiesByCity.get(cityKey)!.push(item);
    }

    const newSecondSetFacilities: CreateFacilityParams[] = [];

    // Process second set and look for matches in the first set
    for (const item of second) {
      const cityKey = (item.city || 'unknown').toLowerCase();
      const candidates = facilitiesByCity.get(cityKey) || [];

      if (candidates.length === 0) {
        newSecondSetFacilities.push(item);
        continue;
      }

      let matchedIndex = -1;

      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        if (!this.areLocationsClose(item, candidate)) {
          continue;
        }

        const isSame = await this.matcher.areSameFacility(candidate, item);
        if (isSame) {
          matchedIndex = i;
          break;
        }
      }

      if (matchedIndex !== -1) {
        candidates[matchedIndex] = this.combine(candidates[matchedIndex], item);
      } else {
        newSecondSetFacilities.push(item);
      }
    }

    // Collect all items from `first` (some merged) and unmatched items from `second`
    const finalSet: CreateFacilityParams[] = [];
    for (const list of facilitiesByCity.values()) {
      finalSet.push(...list);
    }

    return [...finalSet, ...newSecondSetFacilities];
  }
}
