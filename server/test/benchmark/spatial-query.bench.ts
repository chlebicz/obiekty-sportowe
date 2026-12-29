import { DataSource } from 'typeorm';
import { env } from '../../src/env';
import { Facility } from '../../src/facilities/facility.entity';
import { FacilityRepository } from '../../src/facilities/facility.repository';
import { FacilitiesService } from '../../src/facilities/facilities.service';

async function runBenchmark() {
  console.log('Starting benchmark...');

  const dataSource = new DataSource({
    type: 'postgres',
    host: env('DB_HOST', 'localhost'),
    port: Number(env('DB_PORT', '5432')),
    database: env('DB_NAME', 'obiekty_sportowe'),
    username: env('DB_USER', 'postgres'),
    password: env('DB_PASSWORD', 'postgres'),
    entities: [Facility],
    synchronize: true, // Auto-create schema
    logging: false,
  });

  try {
    await dataSource.initialize();
    console.log('Database connected.');

    // FacilityRepository has a custom constructor that takes DataSource
    const repository = new FacilityRepository(dataSource);

    // 1. Seed Data
    const FACILITY_COUNT = 10000;
    console.log(`Seeding ${FACILITY_COUNT} facilities...`);

    // Check current count
    const currentCount = await repository.count();
    if (currentCount < FACILITY_COUNT) {
      const facilitiesToCreate = [];
      for (let i = 0; i < FACILITY_COUNT; i++) {
        // Random location in Poland approx (lat 49-54, lng 14-24)
        const lat = 49 + Math.random() * 5;
        const lng = 14 + Math.random() * 10;

        facilitiesToCreate.push(
          repository.create({
            name: `Benchmark Gym ${i}`,
            streetName: 'Test St',
            streetNumber: `${i}`,
            postalCode: '00-000',
            city: 'Test City',
            phone: '123456789',
            location: {
              type: 'Point',
              coordinates: [lng, lat],
            },
            serviceTypes: [],
            filters: [],
            cards: [],
            images: [],
            openHours: [],
            seasonal: false,
            open24h: false,
          }),
        );
      }
      await repository.save(facilitiesToCreate, { chunk: 1000 });
      console.log('Seeding complete.');
    } else {
      console.log('Data already seeded.');
    }

    // 2. Measure Query Performance
    console.log('Running spatial queries...');

    const service = new FacilitiesService(repository);

    // Define a bounding box that covers a chunk of the map
    const bounds = {
      swLat: 50.0,
      swLng: 19.0,
      neLat: 51.0,
      neLng: 21.0,
    };

    const iterations = 20;

    // Legacy PostGIS ST_ClusterKMeans
    const dbStart = performance.now();
    for (let i = 0; i < iterations; i++) {
      await repository.findOnMap({
        bounds,
        serviceTypes: [],
        filters: [],
        cards: [],
      });
    }
    const dbDuration = performance.now() - dbStart;

    // In-memory server index (cold load + warm queries)
    const coldStart = performance.now();
    await service.findOnMap({
      bounds: {
        southWest: { lat: bounds.swLat, lng: bounds.swLng },
        northEast: { lat: bounds.neLat, lng: bounds.neLng },
      },
    });
    const coldDuration = performance.now() - coldStart;

    const memStart = performance.now();
    for (let i = 0; i < iterations; i++) {
      await service.findOnMap({
        bounds: {
          southWest: { lat: bounds.swLat, lng: bounds.swLng },
          northEast: { lat: bounds.neLat, lng: bounds.neLng },
        },
      });
    }
    const memDuration = performance.now() - memStart;

    console.log(`\nBenchmark Results (${iterations} queries):`);
    console.log(
      `PostGIS ST_ClusterKMeans: total=${dbDuration.toFixed(2)}ms, avg=${(dbDuration / iterations).toFixed(2)}ms`,
    );
    console.log(
      `In-memory cold load (DB fetch + pyramid build): ${coldDuration.toFixed(2)}ms`,
    );
    console.log(
      `In-memory warm queries:   total=${memDuration.toFixed(2)}ms, avg=${(memDuration / iterations).toFixed(4)}ms`,
    );
    console.log(
      `Speedup (warm vs PostGIS): ${(dbDuration / memDuration).toFixed(1)}x`,
    );
  } catch (error) {
    console.error('Benchmark failed:', error);
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  }
}

// Check if running directly
if (require.main === module) {
  void runBenchmark();
}
