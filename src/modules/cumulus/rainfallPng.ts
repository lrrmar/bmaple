import { decode } from 'fast-png';

import type { PngEncodingVersion } from './catalogue';
import { RainfallColourBin, rainfallColourScale } from './rainfallColourScale';

export const decodeRainfall = (
  red: number,
  green: number,
  blue: number,
  version: PngEncodingVersion,
): number | null => {
  let code: number;
  let nodata: number;
  switch (version) {
    case 1:
      code = red * 256 + green;
      nodata = 65535;
      break;
    case 2:
      code = blue * 65536 + red * 256 + green;
      nodata = 16777215;
      break;
    default:
      throw new Error(`Unsupported data PNG encoding version: ${version}`);
  }
  return code === nodata ? null : code * 0.1;
};

export const colouriseRainfallPng = (
  bytes: ArrayBuffer,
  version: PngEncodingVersion,
  scale: readonly RainfallColourBin[] = rainfallColourScale,
) => {
  const png = decode(bytes, { checkCrc: true });
  if (png.depth !== 8 || png.channels !== 3 || png.palette) {
    throw new Error('Rainfall PNG must contain 8-bit RGB pixels');
  }
  if (
    scale.length === 0 ||
    scale.some(
      (bin, index) =>
        !Number.isFinite(bin.minimumMm) ||
        bin.minimumMm < 0 ||
        !/^#[0-9a-f]{6}$/i.test(bin.colour) ||
        (index > 0 && bin.minimumMm <= scale[index - 1].minimumMm),
    )
  ) {
    throw new Error('Invalid rainfall colour scale');
  }
  const colours = scale.map((bin) => {
    const hex = parseInt(bin.colour.slice(1), 16);
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  });
  const rgba = new Uint8ClampedArray(png.width * png.height * 4);
  for (let pixel = 0; pixel < png.width * png.height; pixel++) {
    const offset = pixel * 3;
    const rainfall = decodeRainfall(
      png.data[offset],
      png.data[offset + 1],
      png.data[offset + 2],
      version,
    );
    if (rainfall === null) continue;
    for (let bin = scale.length - 1; bin >= 0; bin--) {
      if (rainfall >= scale[bin].minimumMm) {
        rgba[pixel * 4] = colours[bin][0];
        rgba[pixel * 4 + 1] = colours[bin][1];
        rgba[pixel * 4 + 2] = colours[bin][2];
        rgba[pixel * 4 + 3] = 255;
        break;
      }
    }
  }
  return { width: png.width, height: png.height, rgba };
};

export const loadRainfallCanvas = async (
  url: string,
  signal: AbortSignal,
  version: PngEncodingVersion,
): Promise<HTMLCanvasElement> => {
  const response = await fetch(url, { signal, cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Rainfall PNG request failed (${response.status}): ${url}`);
  }
  // Decode the compressed bytes directly: browser colour management must not
  // alter the packed channel bytes before they become rainfall values.
  const { width, height, rgba } = colouriseRainfallPng(
    await response.arrayBuffer(),
    version,
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot create rainfall rendering canvas');
  const image = context.createImageData(width, height);
  image.data.set(rgba);
  context.putImageData(image, 0, 0);
  return canvas;
};
