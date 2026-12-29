// Stand-in for Google Places Autocomplete until the Maps key exists: a list of Dhaka-area centres.
export interface AreaDef {
  name: string;
  lat: number;
  lon: number;
}

/** Approximate Dhaka-area centres used for seeding and for the place picker. */
export const AREAS: AreaDef[] = [
  { name: 'Gulshan 2', lat: 23.7925, lon: 90.4143 },
  { name: 'Banani', lat: 23.7937, lon: 90.4066 },
  { name: 'Bashundhara R/A', lat: 23.8193, lon: 90.4526 },
  { name: 'Mirpur 10', lat: 23.8069, lon: 90.3685 },
  { name: 'Dhanmondi', lat: 23.7461, lon: 90.3742 },
  { name: 'Motijheel', lat: 23.733, lon: 90.4172 },
  { name: 'Mohammadpur', lat: 23.7662, lon: 90.3589 },
  { name: 'Uttara Sector 1', lat: 23.8759, lon: 90.3795 },
  { name: 'Badda', lat: 23.7806, lon: 90.4258 },
  { name: 'Rampura', lat: 23.7615, lon: 90.4258 },
  { name: 'Tejgaon', lat: 23.7587, lon: 90.3925 },
  { name: 'Malibagh', lat: 23.7488, lon: 90.4125 },
  { name: 'Khilgaon', lat: 23.7508, lon: 90.4287 },
  { name: 'Farmgate', lat: 23.7561, lon: 90.3872 },
  { name: 'Wari', lat: 23.7176, lon: 90.4149 },
  { name: 'Jatrabari', lat: 23.7104, lon: 90.4344 },
  { name: 'Mirpur 1', lat: 23.7956, lon: 90.3537 },
  { name: 'Savar', lat: 23.8583, lon: 90.2667 },
  { name: 'Narayanganj', lat: 23.6238, lon: 90.5 },
  { name: 'Tongi', lat: 23.8917, lon: 90.4047 },
];

/** Bangla names of the areas above (also the old prototype's wording for Gulshan/Banani, Mirpur 10, Dhanmondi, Mohammadpur, Uttara). */
const AREA_BN: Record<string, string> = {
  'Gulshan 2': 'গুলশান 2',
  'Banani': 'বনানী',
  'Bashundhara R/A': 'বসুন্ধরা আবাসিক এলাকা',
  'Mirpur 10': 'মিরপুর 10',
  'Dhanmondi': 'ধানমন্ডি',
  'Motijheel': 'মতিঝিল',
  'Mohammadpur': 'মোহাম্মদপুর',
  'Uttara Sector 1': 'উত্তরা সেক্টর 1',
  'Badda': 'বাড্ডা',
  'Rampura': 'রামপুরা',
  'Tejgaon': 'তেজগাঁও',
  'Malibagh': 'মালিবাগ',
  'Khilgaon': 'খিলগাঁও',
  'Farmgate': 'ফার্মগেট',
  'Wari': 'ওয়ারী',
  'Jatrabari': 'যাত্রাবাড়ী',
  'Mirpur 1': 'মিরপুর 1',
  'Savar': 'সাভার',
  'Narayanganj': 'নারায়ণগঞ্জ',
  'Tongi': 'টঙ্গী',
  'Dhaka': 'ঢাকা',
};
export const areaBn = (name: string): string => AREA_BN[name] ?? name;
