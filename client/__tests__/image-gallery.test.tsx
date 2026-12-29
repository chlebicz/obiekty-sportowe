import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import ImageGallery from '@/app/map/image-gallery';

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}));

describe('ImageGallery', () => {
  it('renders empty state when there are no images', () => {
    render(<ImageGallery images={[]} />);

    expect(screen.getByText('noImages')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows friendly placeholder when an image fails to load and allows navigating to another image', () => {
    render(
      <ImageGallery
        images={['https://example.com/broken.jpg', 'https://example.com/ok.jpg']}
      />
    );

    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('src', 'https://example.com/broken.jpg');

    fireEvent.error(img);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('imageUnavailable')).toBeInTheDocument();

    const buttons = screen.getAllByRole('button');
    // buttons[0] = prev, buttons[1] = next
    fireEvent.click(buttons[1]);

    const nextImg = screen.getByRole('img');
    expect(nextImg).toHaveAttribute('src', 'https://example.com/ok.jpg');
    expect(screen.queryByText('imageUnavailable')).not.toBeInTheDocument();

    // Navigating back remembers that the first image failed
    fireEvent.click(buttons[0]);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('imageUnavailable')).toBeInTheDocument();
  });

  it('shows friendly placeholder immediately for empty image URL', () => {
    render(<ImageGallery images={['']} />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('imageUnavailable')).toBeInTheDocument();
  });
});
