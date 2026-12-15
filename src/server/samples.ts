export interface SampleAsset {
  id: string;
  label: string;
  category: string;
  filename: string;
}

export const SAMPLE_ASSETS: SampleAsset[] = [
  {
    id: 'sneaker',
    label: 'Suede Sneaker',
    category: 'Footwear',
    filename: 'sample_sneaker_concrete_1797272829201.jpg',
  },
  {
    id: 'kettle',
    label: 'Gooseneck Kettle',
    category: 'Kitchenware',
    filename: 'sample_kettle_counter_1797272830662.jpg',
  },
  {
    id: 'headphones',
    label: 'Studio Headphones',
    category: 'Audio',
    filename: 'sample_headphones_desk_1797272830119.jpg',
  },
  {
    id: 'serum',
    label: 'Botanical Serum',
    category: 'Skincare',
    filename: 'sample_serum_stone_1797272829792.jpg',
  },
];
