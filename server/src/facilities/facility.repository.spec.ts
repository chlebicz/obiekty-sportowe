import { DataSource } from 'typeorm';
import { FacilityRepository } from './facility.repository';
import { Facility } from './facility.entity';

describe('FacilityRepository', () => {
  let repo: FacilityRepository;
  let mockQb: {
    whereWithinDistance: jest.Mock;
    andWhere: jest.Mock;
    addSelect: jest.Mock;
    orderBy: jest.Mock;
    offset: jest.Mock;
    limit: jest.Mock;
    getMany: jest.Mock;
  };

  beforeEach(() => {
    const mockDataSource = {
      createEntityManager: jest.fn().mockReturnValue({}),
    } as unknown as DataSource;

    repo = new FacilityRepository(mockDataSource);

    mockQb = {
      whereWithinDistance: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    jest.spyOn(repo, 'createQueryBuilder').mockReturnValue(mockQb as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('findWithinDistance', () => {
    it('queries facilities within distance ordered by distance by default', async () => {
      const mockFacilities = [{ id: 1 } as Facility];
      mockQb.getMany.mockResolvedValue(mockFacilities);

      const result = await repo.findWithinDistance({
        point: { lat: 52.2297, lng: 21.0122 },
        distance: 1500,
        serviceTypes: ['gym'],
        filters: ['parking'],
        cards: ['MultiSport'],
        orderBy: 'distance',
        page: 2,
      });

      expect(result).toEqual(mockFacilities);
      expect(mockQb.whereWithinDistance).toHaveBeenCalledWith(
        52.2297,
        21.0122,
        1500,
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        '"serviceTypes" @> :serviceTypes::text[]',
        { serviceTypes: ['gym'] },
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'filters @> :filters::text[]',
        { filters: ['parking'] },
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith('cards @> :cards::text[]', {
        cards: ['MultiSport'],
      });
      expect(mockQb.addSelect).toHaveBeenCalledWith(
        'ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)',
        'distance',
      );
      expect(mockQb.orderBy).toHaveBeenCalledWith('distance', 'ASC');
      expect(mockQb.offset).toHaveBeenCalledWith(20);
      expect(mockQb.limit).toHaveBeenCalledWith(10);
    });

    it('applies name similarity filter and orders by name when requested', async () => {
      await repo.findWithinDistance({
        point: { lat: 50.0647, lng: 19.945 },
        distance: 500,
        serviceTypes: [],
        filters: [],
        cards: [],
        name: 'Fitness',
        orderBy: 'name',
        page: 0,
      });

      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'similarity(name, :name) > 0.3',
        { name: 'Fitness' },
      );
      expect(mockQb.addSelect).not.toHaveBeenCalled();
      expect(mockQb.orderBy).toHaveBeenCalledWith('name');
      expect(mockQb.offset).toHaveBeenCalledWith(0);
      expect(mockQb.limit).toHaveBeenCalledWith(10);
    });
  });
});
