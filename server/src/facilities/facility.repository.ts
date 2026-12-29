import { Repository, DataSource, SelectQueryBuilder } from 'typeorm';
import { Facility } from './facility.entity';
import type { MapIndexFacilityRow } from './facility-spatial-index';

export interface Location {
  lat: number;
  lng: number;
}

export interface RawMapFacilitySummary {
  id: number;
  name: string;
}

export type RawMapObject =
  | {
      type: 'cluster';
      value: {
        count: number;
        location: { coordinates: [number, number] };
        facilities?: RawMapFacilitySummary[];
      };
    }
  | {
      type: 'singleton';
      value: {
        id: number;
        location: { coordinates: [number, number] };
      };
    };

class FacilityQueryBuilder extends SelectQueryBuilder<any> {
  whereInBounds(
    swLat: number,
    swLng: number,
    neLat: number,
    neLng: number,
  ): FacilityQueryBuilder {
    return this.andWhere(
      `
        ST_Within(
          location,
          ST_MakeEnvelope(:swLng, :swLat, :neLng, :neLat, 4326)
        )
      `,
      { swLng, swLat, neLng, neLat },
    );
  }

  whereWithinDistance(
    lat: number,
    lng: number,
    distance: number,
  ): FacilityQueryBuilder {
    return this.andWhere(
      `
        ST_DWithin(
          location::geography,
          ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
          :distance
        )
      `,
      { lng, lat, distance },
    );
  }

  selectClustered(k: number, from: string, includeFacilities = false) {
    const selectFields = includeFacilities
      ? 'f.location, f.id, f.name'
      : 'f.location, f.id';

    const clusterValueFields = includeFacilities
      ? `
          'count', COUNT(*),
          'location', ST_AsGeoJSON(
            ST_Centroid(ST_Collect(c.location))
          )::jsonb,
          'facilities', jsonb_agg(
            jsonb_build_object(
              'id', c.id,
              'name', c.name
            ) ORDER BY c.name ASC
          )
        `
      : `
          'count', COUNT(*),
          'location', ST_AsGeoJSON(
            ST_Centroid(ST_Collect(c.location))
          )::jsonb
        `;

    return this.addCommonTableExpression(
      this.createQueryBuilder()
        .select('LEAST(:k, COUNT(f.*))::int AS k')
        .setParameters({ k })
        .from(from, 'f'),
      'params',
    )
      .addCommonTableExpression(
        this.createQueryBuilder()
          .select(selectFields)
          .addSelect(
            `
              ST_ClusterKMeans(
                f.location, (SELECT k FROM params)
              ) OVER () AS cluster_id
            `,
          )
          .setParameters({ k })
          .from(from, 'f'),
        'clustered',
      )
      .select(
        `
          CASE
            WHEN COUNT(*) = 1 THEN jsonb_agg(
              jsonb_build_object(
                'type', 'singleton',
                'value', to_jsonb(c.*) - 'cluster_id'
              )
            ) -> 0
            ELSE jsonb_build_object(
              'type', 'cluster',
              'value', jsonb_build_object(
                ${clusterValueFields}
              )
            )
          END AS result
        `,
      )
      .from('clustered', 'c')
      .groupBy('cluster_id');
  }
}

export class FacilityRepository extends Repository<Facility> {
  constructor(private dataSource: DataSource) {
    super(Facility, dataSource.createEntityManager());
  }

  createRawQueryBuilder(): FacilityQueryBuilder {
    return new FacilityQueryBuilder(this.dataSource.createQueryBuilder());
  }

  createQueryBuilder(): FacilityQueryBuilder {
    return new FacilityQueryBuilder(super.createQueryBuilder());
  }

  async findOnMap({
    bounds: { swLat, swLng, neLat, neLng },
    serviceTypes,
    filters,
    cards,
    name,
    includeFacilities = false,
  }: {
    bounds: {
      swLat: number;
      swLng: number;
      neLat: number;
      neLng: number;
    };
    serviceTypes: string[];
    filters: string[];
    cards: string[];
    name?: string;
    includeFacilities?: boolean;
  }): Promise<RawMapObject[]> {
    let inBounds = this.createRawQueryBuilder()
      .select('*')
      .from('facilities', 'f') as FacilityQueryBuilder;

    inBounds = inBounds
      .whereInBounds(swLat, swLng, neLat, neLng)
      .andWhere('"serviceTypes" @> :serviceTypes::text[]', { serviceTypes })
      .andWhere('filters @> :filters::text[]', { filters })
      .andWhere('cards @> :cards::text[]', { cards });

    if (name)
      inBounds = inBounds.andWhere('similarity(name, :name) > 0.3', { name });

    const qb = this.createRawQueryBuilder()
      .addCommonTableExpression(inBounds, 'in_bounds')
      .selectClustered(20, 'in_bounds', includeFacilities);

    const rows = (await qb.execute()) as { result: RawMapObject }[];
    return rows.map((o) => o.result);
  }

  async fullSearch({
    bounds: { swLat, swLng, neLat, neLng },
    serviceTypes,
    filters,
    cards,
    name,
    orderBy,
    page,
  }: {
    bounds: {
      swLat: number;
      swLng: number;
      neLat: number;
      neLng: number;
    };
    serviceTypes: string[];
    filters: string[];
    cards: string[];
    name?: string;
    orderBy: 'name';
    page: number;
  }): Promise<Facility[]> {
    const objectsPerPage = 10;

    let qb = this.createQueryBuilder()
      .whereInBounds(swLat, swLng, neLat, neLng)
      .andWhere('"serviceTypes" @> :serviceTypes::text[]', { serviceTypes })
      .andWhere('filters @> :filters::text[]', { filters })
      .andWhere('cards @> :cards::text[]', { cards })
      .orderBy(orderBy)
      .offset(objectsPerPage * page)
      .limit(objectsPerPage);

    if (name) qb = qb.andWhere('similarity(name, :name) > 0.3', { name });

    return await qb.getMany();
  }

  async findWithinDistance({
    point: { lat, lng },
    distance,
    serviceTypes,
    filters,
    cards,
    name,
    orderBy,
    page,
  }: {
    point: Location;
    distance: number;
    serviceTypes: string[];
    filters: string[];
    cards: string[];
    name?: string;
    orderBy: 'distance' | 'name';
    page: number;
  }): Promise<Facility[]> {
    const objectsPerPage = 10;

    let qb = this.createQueryBuilder()
      .whereWithinDistance(lat, lng, distance)
      .andWhere('"serviceTypes" @> :serviceTypes::text[]', { serviceTypes })
      .andWhere('filters @> :filters::text[]', { filters })
      .andWhere('cards @> :cards::text[]', { cards });

    if (name) qb = qb.andWhere('similarity(name, :name) > 0.3', { name });

    if (orderBy === 'distance') {
      qb = qb
        .addSelect(
          'ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)',
          'distance',
        )
        .orderBy('distance', 'ASC');
    } else {
      qb = qb.orderBy(orderBy);
    }

    qb = qb.offset(objectsPerPage * page).limit(objectsPerPage);

    return (await qb.getMany()) as Facility[];
  }

  async fuzzySearch(input: string) {
    return this.createRawQueryBuilder()
      .select('id, name, city')
      .from('facilities', 'f')
      .where('similarity(name, :input) > 0.3')
      .orderBy('similarity(name, :input)', 'DESC')
      .setParameters({ input })
      .take(10)
      .execute();
  }

  async findAllForMapIndex(): Promise<MapIndexFacilityRow[]> {
    const raw = (await this.createRawQueryBuilder()
      .select('f.id', 'id')
      .addSelect('f.name', 'name')
      .addSelect('ST_X(f.location)', 'lng')
      .addSelect('ST_Y(f.location)', 'lat')
      .addSelect('f."serviceTypes"', 'serviceTypes')
      .addSelect('f.filters', 'filters')
      .addSelect('f.cards', 'cards')
      .from('facilities', 'f')
      .execute()) as Array<{
      id: number | string;
      name: string;
      lng: number | string;
      lat: number | string;
      serviceTypes: string[] | null;
      filters: string[] | null;
      cards: string[] | null;
    }>;

    return raw.map((row) => ({
      id: Number(row.id),
      name: row.name,
      lng: Number(row.lng),
      lat: Number(row.lat),
      serviceTypes: row.serviceTypes ?? [],
      filters: row.filters ?? [],
      cards: row.cards ?? [],
    }));
  }

  async getDistinctValues(arrayField: 'serviceTypes' | 'filters' | 'cards') {
    const raw = await this.createRawQueryBuilder()
      .select(`DISTINCT(unnest("${arrayField}"))`)
      .from('facilities', 'f')
      .execute();

    return raw.map((el: any) => el.unnest);
  }
}
