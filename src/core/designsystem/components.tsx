import React, { useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { Currency, Language, PromiseStatus } from '../../domain/model/types';
import { formatMinorAmount } from '../formatting/formatters';
import { getStrings } from '../i18n/strings';
import { AppShapes } from './tokens';

/* ============================================================================
 * WaffiLogoMark & BrandLogo — Capital W with Checkmark (#0B3D2E & #C9A227)
 * ==========================================================================*/
export const WaffiLogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 36,
  className = '',
}) => (
  <img
    src="./pwa-512x512.png"
    alt="وَفّي بلس - Waffi Plus"
    width={size}
    height={size}
    style={{ width: size, height: size }}
    className={`shrink-0 rounded-xl object-contain select-none ${className}`}
  />
);

export const BrandLogo: React.FC<{
  language: Language;
  compact?: boolean;
  showSlogan?: boolean;
}> = ({ language, compact = false, showSlogan = true }) => {
  const s = getStrings(language);
  return (
    <div className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <WaffiLogoMark size={36} />
      {!compact && (
        <div className="flex flex-col text-start leading-tight">
          <span className="text-base sm:text-lg font-extrabold tracking-tight text-[#0B3D2E] dark:text-[#E2C15A]">
            {s.appName}
          </span>
          {showSlogan && (
            <span className="text-[11px] font-bold text-[#C9A227] dark:text-[#C9A227]">
              {s.appSubtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * AppButton
 * ==========================================================================*/
export interface AppButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
  fullWidth?: boolean;
}

export const AppButton: React.FC<AppButtonProps> = ({
  variant = 'primary',
  size = 'md',
  icon,
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  const variantClasses: Record<NonNullable<AppButtonProps['variant']>, string> = {
    primary: 'glass-6d-base glass-6d-primary',
    secondary: 'glass-6d-base glass-6d-surface',
    outline: 'glass-6d-base glass-6d-surface',
    ghost:
      'glass-6d-base bg-white/40 dark:bg-slate-800/40 text-slate-700 dark:text-slate-200 border border-slate-300/60 dark:border-slate-700/60 hover:border-blue-400/70',
    danger: 'glass-6d-base glass-6d-danger',
    success: 'glass-6d-base glass-6d-success',
  };

  const sizeClasses: Record<NonNullable<AppButtonProps['size']>, string> = {
    sm: 'min-h-[34px] px-2.5 py-1 text-xs font-semibold gap-1.5',
    md: 'min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold gap-1.5',
    lg: 'min-h-[44px] px-4 py-2 text-sm font-bold gap-2',
  };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center ${AppShapes.button} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {icon && <span className="shrink-0 flex items-center">{icon}</span>}
      {children}
    </button>
  );
};

/* ============================================================================
 * AppCard — Single elevation depth, hairline border, generous breathing room
 * ==========================================================================*/
export interface AppCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  padding?: 'none' | 'sm' | 'md';
}

export const AppCard: React.FC<AppCardProps> = ({
  children,
  className = '',
  onClick,
  padding = 'md',
}) => {
  const padClass = padding === 'none' ? '' : padding === 'sm' ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5';
  const interactiveClass = onClick
    ? 'cursor-pointer hover:border-blue-300 dark:hover:border-blue-700 transition-colors duration-150 text-start w-full'
    : '';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 ${AppShapes.card} ${padClass} ${interactiveClass} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${className}`}
      >
        {children}
      </button>
    );
  }

  return (
    <div
      className={`bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 ${AppShapes.card} ${padClass} ${className}`}
    >
      {children}
    </div>
  );
};

/* ============================================================================
 * AmountText — Strict tabular numerals, minor units, semantic color + label
 * ==========================================================================*/
export interface AmountTextProps {
  amountMinor: number;
  currency: Currency;
  language?: Language;
  tone?: 'auto' | 'forMe' | 'onMe' | 'neutral' | 'warning';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showDirectionLabel?: boolean;
  showSign?: boolean;
  className?: string;
}

export const AmountText: React.FC<AmountTextProps> = ({
  amountMinor,
  currency,
  language = Language.AR,
  tone = 'auto',
  size = 'md',
  showDirectionLabel = false,
  showSign = false,
  className = '',
}) => {
  const s = getStrings(language);

  const resolvedTone =
    tone === 'auto'
      ? amountMinor > 0
        ? 'forMe'
        : amountMinor < 0
        ? 'onMe'
        : 'neutral'
      : tone;

  const toneClass: Record<string, string> = {
    forMe: 'text-emerald-700 dark:text-emerald-400',
    onMe: 'text-red-600 dark:text-red-400',
    warning: 'text-amber-700 dark:text-amber-400',
    neutral: 'text-slate-900 dark:text-slate-100',
  };

  const sizeClass: Record<NonNullable<AmountTextProps['size']>, string> = {
    sm: 'text-sm font-semibold',
    md: 'text-base font-bold',
    lg: 'text-xl sm:text-2xl font-bold',
    xl: 'text-2xl sm:text-3xl font-bold',
  };

  const directionLabel =
    amountMinor > 0 ? s.common.forMe : amountMinor < 0 ? s.common.onMe : s.common.settled;

  const formatted = formatMinorAmount(Math.abs(amountMinor), currency, language, {
    showSign: false,
  });
  const prefix = showSign ? (amountMinor > 0 ? '+' : amountMinor < 0 ? '-' : '') : '';

  return (
    <span className={`inline-flex items-baseline gap-1.5 flex-wrap ${className}`}>
      <span
        dir="ltr"
        className={`font-num tabular-nums tracking-tight ${sizeClass[size]} ${toneClass[resolvedTone]}`}
      >
        {prefix}
        {formatted}
      </span>
      {showDirectionLabel && (
        <span className={`text-xs font-medium ${toneClass[resolvedTone]}`}>
          {directionLabel}
        </span>
      )}
    </span>
  );
};

/* ============================================================================
 * StatusChip — Explicit semantic status label (never hue-only)
 * ==========================================================================*/
export type StatusChipVariant = PromiseStatus | 'PENDING' | 'NEEDS_FOLLOW_UP' | 'ARCHIVED';

export const StatusChip: React.FC<{
  status: StatusChipVariant;
  language?: Language;
  customLabel?: string;
}> = ({ status, language = Language.AR, customLabel }) => {
  const s = getStrings(language);

  const label =
    customLabel ??
    (status === 'NEEDS_FOLLOW_UP'
      ? s.needsFollowUp
      : status === 'PENDING'
      ? s.debtStatuses.pending
      : status === 'ARCHIVED'
      ? language === Language.AR
        ? 'موقوف / معطّل'
        : 'Disabled'
      : s.promiseStatuses[status]);

  const styles: Record<StatusChipVariant, string> = {
    [PromiseStatus.OVERDUE]:
      'text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950/60 border border-red-200/80 dark:border-red-900/60',
    [PromiseStatus.DUE_TODAY]:
      'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-900/60',
    [PromiseStatus.PROMISED]:
      'text-blue-700 bg-blue-50 dark:text-blue-300 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-900/60',
    PENDING:
      'text-blue-700 bg-blue-50 dark:text-blue-300 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-900/60',
    [PromiseStatus.PAID]:
      'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-900/60',
    [PromiseStatus.CANCELLED]:
      'text-slate-600 bg-slate-100 dark:text-slate-400 dark:bg-slate-800 border border-slate-200 dark:border-slate-700',
    NEEDS_FOLLOW_UP:
      'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-900/60',
    ARCHIVED:
      'text-slate-600 bg-slate-100 dark:text-slate-400 dark:bg-slate-800 border border-slate-200 dark:border-slate-700',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold ${AppShapes.chip} whitespace-nowrap shrink-0 ${styles[status]}`}
    >
      {label}
    </span>
  );
};

/* ============================================================================
 * EmptyState
 * ==========================================================================*/
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
}> = ({ icon, title, description, action, secondaryAction }) => {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl px-6 py-10 text-center flex flex-col items-center justify-center max-w-xl mx-auto">
      <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center mb-4">
        {icon}
      </div>
      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1.5">{title}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mb-5 leading-relaxed">
        {description}
      </p>
      {(action || secondaryAction) && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {action}
          {secondaryAction}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * SearchBar
 * ==========================================================================*/
export const SearchBar: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
}> = ({ value, onChange, placeholder, className = '', autoFocus = false }) => {
  return (
    <div className={`relative flex items-center ${className}`}>
      <Search
        className="w-4 h-4 text-slate-400 absolute start-3.5 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[44px] ps-10 pe-9 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-colors"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute end-2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

/* ============================================================================
 * FilterChipRow — Interactive segmented filter buttons
 * ==========================================================================*/
export interface FilterOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function FilterChipRow<T extends string>({
  options,
  selected,
  onSelect,
  className = '',
}: {
  options: FilterOption<T>[];
  selected: T;
  onSelect: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar ${className}`}
      role="tablist"
    >
      {options.map((opt) => {
        const isActive = opt.value === selected;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(opt.value)}
            className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 cursor-pointer glass-6d-base ${
              isActive ? 'glass-6d-primary' : 'glass-6d-surface'
            }`}
          >
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className={`ms-1.5 font-num tabular-nums ${
                  isActive ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * AppModal — Responsive Sheet on mobile, Dialog on desktop
 * ==========================================================================*/
export const AppModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, size = 'md', children }) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const widthClass =
    size === 'xl' ? 'sm:max-w-3xl' : size === 'lg' ? 'sm:max-w-xl' : 'sm:max-w-lg';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${widthClass} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl`}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-2.5" />

        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[40px] min-h-[40px] -m-1 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 flex-1">{children}</div>
      </div>
    </div>
  );
};
