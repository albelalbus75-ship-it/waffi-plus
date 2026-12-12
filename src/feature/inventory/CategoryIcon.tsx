import React from 'react';
import {
  BatteryCharging,
  Cable,
  Headphones,
  Package,
  Plug,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Speaker,
  Tag,
  Watch,
} from 'lucide-react';
import { CategoryIconName } from '../../domain/model/erpTypes';

export const CATEGORY_ICON_OPTIONS: Array<{
  id: CategoryIconName;
  labelAr: string;
  labelEn: string;
}> = [
  { id: 'smartphone', labelAr: 'جوال', labelEn: 'Phone' },
  { id: 'sparkles', labelAr: 'اكسسوارات', labelEn: 'Accessories' },
  { id: 'plug', labelAr: 'شاحن', labelEn: 'Charger' },
  { id: 'cable', labelAr: 'كيبل', labelEn: 'Cable' },
  { id: 'headphones', labelAr: 'سماعات', labelEn: 'Headphones' },
  { id: 'battery', labelAr: 'بطارية', labelEn: 'Battery' },
  { id: 'speaker', labelAr: 'سبيكر', labelEn: 'Speaker' },
  { id: 'watch', labelAr: 'ساعة', labelEn: 'Watch' },
  { id: 'shield', labelAr: 'حماية', labelEn: 'Protection' },
  { id: 'package', labelAr: 'عام', labelEn: 'Package' },
  { id: 'tag', labelAr: 'توسيم', labelEn: 'Tag' },
];

export const CATEGORY_COLOR_PALETTE: string[] = [
  '#0B3D2E',
  '#C9A227',
  '#0284C7',
  '#7C3AED',
  '#059669',
  '#DC2626',
  '#EA580C',
  '#0F766E',
  '#334155',
];

export const CategoryIcon: React.FC<{
  icon?: CategoryIconName;
  className?: string;
}> = ({ icon = 'package', className = 'w-4 h-4' }) => {
  switch (icon) {
    case 'smartphone':
      return <Smartphone className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'plug':
      return <Plug className={className} />;
    case 'cable':
      return <Cable className={className} />;
    case 'headphones':
      return <Headphones className={className} />;
    case 'battery':
      return <BatteryCharging className={className} />;
    case 'speaker':
      return <Speaker className={className} />;
    case 'watch':
      return <Watch className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'tag':
      return <Tag className={className} />;
    case 'package':
    default:
      return <Package className={className} />;
  }
};
