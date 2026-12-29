import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { FacilitiesService } from './facilities.service';
import { FacilityRepository } from './facility.repository';

describe('FacilitiesService', () => {
  let service: FacilitiesService;
  let repo: Partial<FacilityRepository>;

  const mockDistinctValues = ['val1', 'val2'];

  beforeEach(async () => {
    repo = {
      getDistinctValues: jest.fn().mockResolvedValue(mockDistinctValues),
      findWithinDistance: jest.fn().mockResolvedValue([]),
      findAllForMapIndex: jest.fn().mockResolvedValue([]),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FacilitiesService,
        {
          provide: FacilityRepository,
          useValue: repo,
        },
      ],
    }).compile();

    service = module.get<FacilitiesService>(FacilitiesService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getDistinctValues', () => {
    it('should fetch from repo if cache is empty', async () => {
      const result = await service.getDistinctValues('serviceTypes');
      expect(repo.getDistinctValues).toHaveBeenCalledWith('serviceTypes');
      expect(result).toEqual(mockDistinctValues);
    });

    it('should return cached value if cache is valid', async () => {
      // First call populates cache
      await service.getDistinctValues('serviceTypes');
      expect(repo.getDistinctValues).toHaveBeenCalledTimes(1);

      // Second call should use cache
      const result = await service.getDistinctValues('serviceTypes');
      expect(repo.getDistinctValues).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockDistinctValues);
    });

    it('should re-fetch if cache is expired', async () => {
      // Mock Date.now
      const now = 1000000;
      jest.spyOn(Date, 'now').mockReturnValue(now);

      // Populate cache
      await service.getDistinctValues('serviceTypes');
      expect(repo.getDistinctValues).toHaveBeenCalledTimes(1);

      // Advance time beyond TTL (1 hour + 1ms)
      jest.spyOn(Date, 'now').mockReturnValue(now + 3600 * 1000 + 1);

      // Should fetch again
      const result = await service.getDistinctValues('serviceTypes');
      expect(repo.getDistinctValues).toHaveBeenCalledTimes(2);
      expect(result).toEqual(mockDistinctValues);
    });
  });

  describe('searchWithinDistance', () => {
    it('delegates to repository with defaults and exports facilities', async () => {
      const exported = {
        id: 1,
        name: 'Test Gym',
        location: { lng: 21.01, lat: 52.23 },
      };
      const mockFacility = {
        export: jest.fn().mockReturnValue(exported),
      };
      (repo.findWithinDistance as jest.Mock).mockResolvedValue([mockFacility]);

      const result = await service.searchWithinDistance({
        point: { lat: 52.2297, lng: 21.0122 },
        distance: 1000,
      });

      expect(repo.findWithinDistance).toHaveBeenCalledWith({
        point: { lat: 52.2297, lng: 21.0122 },
        distance: 1000,
        serviceTypes: [],
        filters: [],
        cards: [],
        orderBy: 'distance',
        page: 0,
        name: undefined,
      });
      expect(mockFacility.export).toHaveBeenCalledTimes(1);
      expect(result).toEqual([exported]);
    });

    it('passes optional filters, sorting, and pagination through', async () => {
      await service.searchWithinDistance({
        point: { lat: 50.06, lng: 19.94 },
        distance: 2500,
        name: 'Pool',
        serviceTypes: ['swimming'],
        filters: ['sauna'],
        cards: ['MultiSport'],
        orderBy: 'name',
        page: 3,
      });

      expect(repo.findWithinDistance).toHaveBeenCalledWith({
        point: { lat: 50.06, lng: 19.94 },
        distance: 2500,
        name: 'Pool',
        serviceTypes: ['swimming'],
        filters: ['sauna'],
        cards: ['MultiSport'],
        orderBy: 'name',
        page: 3,
      });
    });
  });

  describe('findOnMap', () => {
    const sampleIndexRows = [
      {
        id: 1,
        name: 'Gym A',
        lng: 21.01,
        lat: 52.23,
        serviceTypes: ['gym'],
        filters: ['parking'],
        cards: ['MultiSport'],
      },
      {
        id: 2,
        name: 'Gym B',
        lng: 21.01,
        lat: 52.23,
        serviceTypes: ['gym'],
        filters: [],
        cards: ['MultiSport'],
      },
      {
        id: 3,
        name: 'Pool C',
        lng: 21.018,
        lat: 52.234,
        serviceTypes: ['swimming'],
        filters: [],
        cards: ['Medicover'],
      },
    ];

    it('clusters in memory and includes sorted cluster facilities when bounds are within max zoom span', async () => {
      (repo.findAllForMapIndex as jest.Mock).mockResolvedValue(sampleIndexRows);

      const result = await service.findOnMap({
        bounds: {
          northEast: { lat: 52.235, lng: 21.02 },
          southWest: { lat: 52.225, lng: 21.0 },
        },
        includeFacilities: true,
      });

      expect(repo.findAllForMapIndex).toHaveBeenCalledTimes(1);
      expect(result).toEqual([
        {
          type: 'cluster',
          value: {
            count: 2,
            location: { lng: 21.01, lat: 52.23 },
            facilities: [
              { id: 1, name: 'Gym A' },
              { id: 2, name: 'Gym B' },
            ],
          },
        },
        {
          type: 'singleton',
          value: {
            id: 3,
            location: { lng: 21.018, lat: 52.234 },
          },
        },
      ]);
    });

    it('reuses cached spatial index across requests and refreshes after TTL or mutation', async () => {
      const now = 1_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);
      (repo.findAllForMapIndex as jest.Mock).mockResolvedValue(sampleIndexRows);

      const bounds = {
        northEast: { lat: 54.0, lng: 23.0 },
        southWest: { lat: 50.0, lng: 18.0 },
      };

      await service.findOnMap({ bounds });
      await service.findOnMap({ bounds, cards: ['MultiSport'] });
      expect(repo.findAllForMapIndex).toHaveBeenCalledTimes(1);

      // Expire TTL
      jest.spyOn(Date, 'now').mockReturnValue(now + service.CACHE_TTL + 1);
      await service.findOnMap({ bounds });
      expect(repo.findAllForMapIndex).toHaveBeenCalledTimes(2);

      // Invalidate via write
      await service.remove(1);
      await service.findOnMap({ bounds });
      expect(repo.findAllForMapIndex).toHaveBeenCalledTimes(3);
    });

    it('throws BadRequestException when includeFacilities is true and bounds exceed max zoom span', async () => {
      await expect(
        service.findOnMap({
          bounds: {
            northEast: { lat: 52.3, lng: 21.1 },
            southWest: { lat: 52.2, lng: 21.0 },
          },
          includeFacilities: true,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(repo.findAllForMapIndex).not.toHaveBeenCalled();
    });

    it('allows large bounds when includeFacilities is false', async () => {
      await service.findOnMap({
        bounds: {
          northEast: { lat: 54.0, lng: 23.0 },
          southWest: { lat: 50.0, lng: 18.0 },
        },
        includeFacilities: false,
      });

      expect(repo.findAllForMapIndex).toHaveBeenCalledTimes(1);
    });
  });
});
