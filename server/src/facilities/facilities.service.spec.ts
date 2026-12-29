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
      findOnMap: jest.fn().mockResolvedValue([]),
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
    it('forwards includeFacilities and maps cluster facilities when bounds are within max zoom span', async () => {
      (repo.findOnMap as jest.Mock).mockResolvedValue([
        {
          type: 'cluster',
          value: {
            count: 2,
            location: { coordinates: [21.01, 52.23] },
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
            location: { coordinates: [21.012, 52.231] },
          },
        },
      ]);

      const result = await service.findOnMap({
        bounds: {
          northEast: { lat: 52.235, lng: 21.02 },
          southWest: { lat: 52.225, lng: 21.0 },
        },
        includeFacilities: true,
      });

      expect(repo.findOnMap).toHaveBeenCalledWith(
        expect.objectContaining({ includeFacilities: true }),
      );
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
            location: { lng: 21.012, lat: 52.231 },
          },
        },
      ]);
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

      expect(repo.findOnMap).not.toHaveBeenCalled();
    });

    it('allows large bounds when includeFacilities is false', async () => {
      await service.findOnMap({
        bounds: {
          northEast: { lat: 54.0, lng: 23.0 },
          southWest: { lat: 50.0, lng: 18.0 },
        },
        includeFacilities: false,
      });

      expect(repo.findOnMap).toHaveBeenCalledWith(
        expect.objectContaining({ includeFacilities: false }),
      );
    });
  });
});
