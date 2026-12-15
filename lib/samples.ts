export interface SampleAsset {
  id: string;
  label: string;
  category: string;
  filename: string;
}

export const SAMPLE_ASSETS: SampleAsset[] = [
  {
    id: 'sneaker',
    label: 'Suede Running Sneaker',
    category: 'Footwear',
    filename: 'sample_sneaker_concrete_1797270630707.jpg',
  },
  {
    id: 'kettle',
    label: 'Matte Gooseneck Kettle',
    category: 'Kitchenware',
    filename: 'sample_kettle_counter_1797270630674.jpg',
  },
  {
    id: 'headphones',
    label: 'Aluminum Studio Headphones',
    category: 'Audio Hardware',
    filename: 'sample_headphones_desk_1797270631404.jpg',
  },
  {
    id: 'serum',
    label: 'Amber Dropper Serum',
    category: 'Skincare',
    filename: 'sample_serum_stone_1797270632231.jpg',
  },
];
