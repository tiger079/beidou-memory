import * as React from 'react';

type NativeImgProps = React.ComponentPropsWithoutRef<'img'>;

export interface ImageProps extends NativeImgProps {
  quality?: number;
  format?: string;
  breakpoints?: Array<number>;
}

export const Image = React.forwardRef<HTMLImageElement, ImageProps>(function Image(
  { quality: _quality, format: _format, breakpoints: _breakpoints, ...rest },
  ref,
) {
  return <img ref={ref} {...rest} />;
});

export default Image;
