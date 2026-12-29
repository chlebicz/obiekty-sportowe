import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PhotoIcon
} from '@heroicons/react/24/outline';
import { useTranslations } from 'next-intl';
import {
  ButtonHTMLAttributes,
  DetailedHTMLProps,
  useEffect,
  useState
} from 'react';

function GalleryDot(
  { active, className, ...props }: { active: boolean } & DetailedHTMLProps<
    ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement
  >
) {
  let resultClassName = 'w-2.5 h-2.5 rounded-full transition cursor-pointer ';
  if (active)
    resultClassName += 'bg-white';
  else
    resultClassName += 'bg-white/50 hover:bg-white/80';

  if (className)
    resultClassName += ' ' + className;

  return (
    <button
      className={resultClassName}
      {...props}
    />
  )
}

function UnavailableImagePlaceholder({
  message,
  className = ''
}: {
  message: string,
  className?: string
}) {
  return (
    <div
      className={`
        bg-gray-200 flex flex-col items-center justify-center
        gap-2 text-gray-500 px-12 text-center ${className}
      `}
    >
      <PhotoIcon className='h-10 w-10 text-gray-400' aria-hidden='true' />
      <span className='text-sm'>{message}</span>
    </div>
  );
}

export default function ImageGallery({ images, className }: {
  images: string[], className?: string
}) {
  const t = useTranslations('ImageGallery');
  const [current, setCurrent] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setCurrent(0);
  }, [images]);

  if (images.length === 0) {
    return (
      <UnavailableImagePlaceholder
        message={t('noImages')}
        className={className}
      />
    );
  }

  const safeCurrent = current < images.length ? current : 0;
  const currentImage = images[safeCurrent];
  const isImageUnavailable = !currentImage || Boolean(failedImages[currentImage]);

  const prev = () =>
    setCurrent((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  const next = () =>
    setCurrent((prev) => (prev === images.length - 1 ? 0 : prev + 1));

  return (
    <div className={`relative overflow-hidden shadow-md ${className}`}>
      {isImageUnavailable ? (
        <UnavailableImagePlaceholder
          message={t('imageUnavailable')}
          className='w-full h-full'
        />
      ) : (
        <img
          key={currentImage}
          src={currentImage}
          alt={t('imageAlt', { number: safeCurrent + 1 })}
          onError={() =>
            setFailedImages((prev) => ({ ...prev, [currentImage]: true }))
          }
          className='w-full h-full object-cover transition-all duration-500'
        />
      )}

      <button
        onClick={prev}
        className='absolute left-3 top-1/2 -translate-y-1/2 bg-black/40
          hover:bg-black/60 text-white p-2 rounded-full transition
          cursor-pointer'
      >
        <ArrowLeftIcon className='h-5 w-5' />
      </button>

      <button
        onClick={next}
        className='absolute right-3 top-1/2 -translate-y-1/2 bg-black/40
          hover:bg-black/60 text-white p-2 rounded-full transition
          cursor-pointer'
      >
        <ArrowRightIcon className='h-5 w-5' />
      </button>

      <div className='absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-2'>
        {images.map((_, idx) => (
          <GalleryDot
            key={idx}
            active={safeCurrent === idx}
            onClick={() => setCurrent(idx)}
          />
        ))}
      </div>
    </div>
  );
}