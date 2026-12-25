/** The driver and car drawn in the logo. Each owner sets their own, and nothing here comes from a photo. */
export interface Face {
  hair: 'short' | 'swept' | 'curly' | 'long' | 'none';
  hairColour: string;
  beard: 'none' | 'stubble' | 'moustache' | 'full';
  glasses: 'none' | 'round' | 'square';
  skin: string;
  helmet: boolean;
  body: 'hatchback' | 'saloon' | 'estate' | 'suv' | 'coupe' | 'van';
  car: string;
}

export const FIRST_FACE: Face = { hair: 'short', hairColour: '#3b2a20', beard: 'none', glasses: 'none', skin: '#d9a47c', helmet: true, body: 'hatchback', car: '#c9d0d6' };
