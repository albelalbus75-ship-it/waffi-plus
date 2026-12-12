import React, { useMemo, useState } from 'react';
import { AlertTriangle, Edit3, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { Language } from '../../../domain/model/types';
import { CategoryIconName, InventoryCategory } from '../../../domain/model/erpTypes';
import {
  AppButton,
  AppCard,
  AppModal,
  EmptyState,
} from '../../../core/designsystem/components';
import {
  deleteInventoryCategory,
  saveInventoryCategory,
  useErpData,
} from '../../../data/local/erpStore';
import { useLedger } from '../../../state/LedgerContext';
import {
  CATEGORY_COLOR_PALETTE,
  CATEGORY_ICON_OPTIONS,
  CategoryIcon,
} from '../CategoryIcon';

export const CategoriesSection: React.FC<{
  onViewLinkedItems?: (categoryId: string) => void;
}> = ({ onViewLinkedItems }) => {
  const { snapshot, showToast } = useLedger();
  const { categories, items } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryCategory | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#0B3D2E');
  const [icon, setIcon] = useState<CategoryIconName>('smartphone');
  const [error, setError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<InventoryCategory | null>(null);
  const [blockedDeleteInfo, setBlockedDeleteInfo] = useState<{
    category: InventoryCategory;
    count: number;
  } | null>(null);

  const statsByCat = useMemo(() => {
    const map = new Map<string, { count: number; totalQty: number }>();
    for (const item of items) {
      if (!item.categoryId) continue;
      const cur = map.get(item.categoryId) ?? { count: 0, totalQty: 0 };
      cur.count += 1;
      cur.totalQty += item.quantity;
      map.set(item.categoryId, cur);
    }
    return map;
  }, [items]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setColor(CATEGORY_COLOR_PALETTE[0]);
    setIcon('smartphone');
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (cat: InventoryCategory) => {
    setEditing(cat);
    setName(cat.name);
    setColor(cat.color);
    setIcon(cat.icon);
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(isAr ? 'اسم التصنيف إلزامي.' : 'Category name is required.');
      return;
    }
    saveInventoryCategory({
      id: editing?.id,
      name,
      color,
      icon,
    });
    setModalOpen(false);
    showToast(
      editing
        ? isAr
          ? 'تم تعديل التصنيف'
          : 'Category updated'
        : isAr
        ? 'تمت إضافة التصنيف'
        : 'Category added',
      'success'
    );
  };

  const handleConfirmDelete = () => {
    if (!pendingDelete) return;
    try {
      deleteInventoryCategory(pendingDelete.id);
      setPendingDelete(null);
      showToast(isAr ? 'تم حذف التصنيف' : 'Category deleted', 'info');
    } catch (err) {
      setPendingDelete(null);
      showToast(err instanceof Error ? err.message : 'تعذر حذف التصنيف', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            {isAr ? 'إدارة التصنيفات' : 'Categories Management'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isAr
              ? 'صنّف بضاعتك (جوالات، اكسسوارات، شواحن، كيابل، سماعات...) بلون وأيقونة مميزة لكل تصنيف'
              : 'Organize products with custom names, colors, and icons'}
          </p>
        </div>

        <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
          {isAr ? 'إضافة تصنيف' : 'Add Category'}
        </AppButton>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon={<FolderPlus className="w-6 h-6" />}
          title={isAr ? 'لا توجد تصنيفات بعد' : 'No categories yet'}
          description={
            isAr
              ? 'أضف أول تصنيف لربط الأصناف وتسهيل البحث والتسعير الجماعي.'
              : 'Add your first category to group items and enable bulk pricing.'
          }
          action={
            <AppButton icon={<Plus className="w-4 h-4" />} onClick={openAdd}>
              {isAr ? 'إضافة تصنيف' : 'Add Category'}
            </AppButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 items-stretch">
          {categories.map((cat) => {
            const st = statsByCat.get(cat.id) ?? { count: 0, totalQty: 0 };
            return (
              <AppCard key={cat.id} padding="sm" className="h-full flex flex-col justify-between gap-3 overflow-hidden">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs"
                      style={{ backgroundColor: cat.color }}
                    >
                      <CategoryIcon icon={cat.icon} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {cat.name}
                      </h3>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-num mt-0.5">
                        {isAr
                          ? `${st.count} صنف · ${st.totalQty} قطعة`
                          : `${st.count} item(s) · ${st.totalQty} qty`}
                      </div>
                    </div>
                  </div>

                  <span
                    className="w-4 h-4 rounded-full border border-white dark:border-slate-800 shadow-xs shrink-0"
                    style={{ backgroundColor: cat.color }}
                    title={cat.color}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => openEdit(cat)}
                    className="w-full min-w-0 min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#0B3D2E] dark:border-emerald-500 text-[#0B3D2E] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isAr ? 'تعديل' : 'Edit'}</span>
                  </button>
                  <button
                    type="button"
                    aria-disabled={st.count > 0}
                    onClick={() => {
                      if (st.count > 0) {
                        setBlockedDeleteInfo({ category: cat, count: st.count });
                      } else {
                        setPendingDelete(cat);
                      }
                    }}
                    className={`w-full min-w-0 min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      st.count > 0
                        ? 'bg-red-50/50 dark:bg-red-950/20 border-red-200/70 dark:border-red-900/50 text-red-400 dark:text-red-500 opacity-60 cursor-not-allowed'
                        : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 cursor-pointer'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isAr ? 'حذف' : 'Delete'}</span>
                  </button>
                </div>
              </AppCard>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      <AppModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? isAr
              ? 'تعديل التصنيف'
              : 'Edit Category'
            : isAr
            ? 'إضافة تصنيف جديد'
            : 'Add Category'
        }
        size="md"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              {isAr ? 'اسم التصنيف *' : 'Category Name *'}
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isAr ? 'مثال: شواحن سريعة' : 'e.g. Fast Chargers'}
              className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
            />
            {error && <p className="text-xs font-semibold text-red-600 mt-1">{error}</p>}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
              {isAr ? 'لون التصنيف' : 'Category Color'}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {CATEGORY_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  className={`w-8 h-8 rounded-xl cursor-pointer transition-transform ${
                    color === hex
                      ? 'ring-2 ring-offset-2 ring-[#C9A227] scale-110'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                  aria-label={hex}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-8 h-8 rounded-lg cursor-pointer border border-slate-200 dark:border-slate-700"
                title={isAr ? 'لون مخصص' : 'Custom color'}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">
              {isAr ? 'أيقونة التصنيف' : 'Category Icon'}
            </label>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {CATEGORY_ICON_OPTIONS.map((opt) => {
                const active = icon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIcon(opt.id)}
                    className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0B3D2E] text-white border-[#C9A227]'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0B3D2E]/40'
                    }`}
                  >
                    <CategoryIcon icon={opt.id} className="w-4 h-4" />
                    <span className="truncate max-w-full">
                      {isAr ? opt.labelAr : opt.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <AppButton type="submit" fullWidth variant="primary">
              {editing ? (isAr ? 'حفظ التعديلات' : 'Save') : isAr ? 'إضافة التصنيف' : 'Add'}
            </AppButton>
            <AppButton type="button" fullWidth variant="outline" onClick={() => setModalOpen(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Blocked Delete Warning Modal (Category has linked items) */}
      <AppModal
        open={Boolean(blockedDeleteInfo)}
        onClose={() => setBlockedDeleteInfo(null)}
        title={isAr ? 'تعذر حذف التصنيف' : 'Cannot Delete Category'}
        size="md"
      >
        {blockedDeleteInfo && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-start gap-3 text-red-800 dark:text-red-200">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-sm font-bold leading-relaxed">
                {isAr
                  ? `لا يمكن حذف التصنيف، يوجد ${blockedDeleteInfo.count} أصناف مرتبطة به`
                  : `Cannot delete category; ${blockedDeleteInfo.count} item(s) are linked to it.`}
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              {onViewLinkedItems && (
                <AppButton
                  fullWidth
                  variant="primary"
                  onClick={() => {
                    const catId = blockedDeleteInfo.category.id;
                    setBlockedDeleteInfo(null);
                    onViewLinkedItems(catId);
                  }}
                >
                  {isAr ? 'عرض الأصناف المرتبطة' : 'View Linked Items'}
                </AppButton>
              )}
              <AppButton
                fullWidth
                variant="outline"
                onClick={() => setBlockedDeleteInfo(null)}
              >
                {isAr ? 'إغلاق' : 'Close'}
              </AppButton>
            </div>
          </div>
        )}
      </AppModal>

      {/* Delete Confirmation Modal (only when 0 linked items) */}
      <AppModal
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={isAr ? 'تأكيد حذف التصنيف' : 'Confirm Delete Category'}
        size="md"
      >
        <div className="space-y-4">
          <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            <p className="font-bold text-red-700 dark:text-red-400">
              {isAr
                ? 'هل أنت متأكد؟ هذا الإجراء لا يمكن التراجع عنه'
                : 'Are you sure? This action cannot be undone'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-num">
              {isAr
                ? `التصنيف: "${pendingDelete?.name ?? ''}" · عدد السجلات المرتبطة: 0`
                : `Category: "${pendingDelete?.name ?? ''}" · Linked records: 0`}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <AppButton fullWidth variant="danger" onClick={handleConfirmDelete}>
              {isAr ? 'نعم، حذف' : 'Yes, Delete'}
            </AppButton>
            <AppButton fullWidth variant="outline" onClick={() => setPendingDelete(null)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
};
