import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { FacilitiesController } from './facilities.controller';
import { FacilitiesService } from './facilities.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FacilityRepository } from './facility.repository';

describe('FacilitiesController', () => {
  let controller: FacilitiesController;
  let service: FacilitiesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FacilitiesController],
      providers: [
        FacilitiesService,
        {
          provide: getRepositoryToken(FacilityRepository),
          useValue: {},
        },
      ],
    }).compile();

    controller = module.get<FacilitiesController>(FacilitiesController);
    service = module.get<FacilitiesService>(FacilitiesService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('searchNearbyFacilities', () => {
    it('delegates to service and wraps result in objects', async () => {
      const mockObjects = [{ id: 1, name: 'Nearby Gym' }];
      const spy = jest
        .spyOn(service, 'searchWithinDistance')
        .mockResolvedValue(mockObjects);

      const res = await controller.searchNearbyFacilities(
        52.2297,
        21.0122,
        1000,
        'Gym',
        'parking',
        'fitness',
        'MultiSport',
        'distance',
        '1',
      );

      expect(spy).toHaveBeenCalledWith({
        point: { lat: 52.2297, lng: 21.0122 },
        distance: 1000,
        name: 'Gym',
        filters: ['parking'],
        serviceTypes: ['fitness'],
        cards: ['MultiSport'],
        orderBy: 'distance',
        page: 1,
      });
      expect(res).toEqual({ objects: mockObjects });
    });

    it('rejects out-of-range latitude', async () => {
      await expect(
        controller.searchNearbyFacilities(95, 21, 1000),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects out-of-range longitude', async () => {
      await expect(
        controller.searchNearbyFacilities(52, -181, 1000),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects negative distance', async () => {
      await expect(
        controller.searchNearbyFacilities(52, 21, -10),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid page', async () => {
      await expect(
        controller.searchNearbyFacilities(
          52,
          21,
          1000,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          '-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects invalid orderby', async () => {
      await expect(
        controller.searchNearbyFacilities(
          52,
          21,
          1000,
          undefined,
          undefined,
          undefined,
          undefined,
          'invalid',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('searchFacilitiesOnMap', () => {
    it('passes includeFacilities=true when include_facilities query is "true"', async () => {
      const mockObjects = [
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
      ];
      const spy = jest
        .spyOn(service, 'findOnMap')
        .mockResolvedValue(mockObjects);

      const res = await controller.searchFacilitiesOnMap(
        '',
        [],
        [],
        [],
        21.1,
        52.3,
        21.0,
        52.2,
        'true',
      );

      expect(spy).toHaveBeenCalledWith({
        bounds: {
          northEast: { lng: 21.1, lat: 52.3 },
          southWest: { lng: 21.0, lat: 52.2 },
        },
        name: '',
        filters: [],
        serviceTypes: [],
        cards: [],
        includeFacilities: true,
      });
      expect(res).toEqual({ objects: mockObjects });
    });

    it('defaults includeFacilities to false when query param is omitted', async () => {
      const spy = jest.spyOn(service, 'findOnMap').mockResolvedValue([]);

      await controller.searchFacilitiesOnMap(
        '',
        [],
        [],
        [],
        21.1,
        52.3,
        21.0,
        52.2,
      );

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          includeFacilities: false,
        }),
      );
    });
  });
});
