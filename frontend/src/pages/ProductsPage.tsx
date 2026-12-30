import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  FileSpreadsheet,
  ImagePlus,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { PRODUCT_CATEGORIES, buildCsvText, storeApi } from '../lib/store';
import { formatINR } from '../lib/format';
import type { Product } from '../types';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Field,
  LoadingState,
  Modal,
  inputCls,
} from '../components/ui';

const EMPTY_FORM = {
  sku: '',
  barcode: '',
  product_name: '',
  brand: '',
  category: 'Eyeglass Frames',
  model: '',
  colour: '',
  size: '',
  material: '',
  purchase_price: '0',
  selling_price: '0',
  gst_rate: '12',
  hsn_sac: '9003',
  current_stock: 10,
  minimum_stock: 5,
  image_url: '',
  description: '',
  is_active: true,
};

export function ProductsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('products:manage');

  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [syncedCloud, setSyncedCloud] = useState(false);
  const [q, setQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState('ALL');
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [uploadingImg, setUploadingImg] = useState(false);

  const [stockModal, setStockModal] = useState<Product | null>(null);
  const [stockDelta, setStockDelta] = useState('5');
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [rows, cloud] = await Promise.all([
        storeApi.listProducts(q, categoryFilter, stockFilter),
        storeApi.isSupabaseSynced(),
      ]);
      setProducts(rows);
      setSyncedCloud(cloud);
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to load products' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [categoryFilter, stockFilter]);

  const stats = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    const totalUnits = active.reduce((a, p) => a + (p.current_stock || 0), 0);
    const lowStock = active.filter((p) => p.current_stock > 0 && p.current_stock <= p.minimum_stock).length;
    const outOfStock = active.filter((p) => p.current_stock <= 0).length;
    const valuation = active.reduce((a, p) => a + (p.current_stock || 0) * parseFloat(p.selling_price || '0'), 0);
    return { activeCount: active.length, totalUnits, lowStock, outOfStock, valuation };
  }, [products]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      sku: p.sku,
      barcode: p.barcode,
      product_name: p.product_name,
      brand: p.brand,
      category: p.category,
      model: p.model,
      colour: p.colour,
      size: p.size,
      material: p.material,
      purchase_price: p.purchase_price,
      selling_price: p.selling_price,
      gst_rate: String(parseFloat(p.gst_rate || '12')),
      hsn_sac: p.hsn_sac,
      current_stock: p.current_stock,
      minimum_stock: p.minimum_stock,
      image_url: p.image_url,
      description: p.description,
      is_active: p.is_active,
    });
    setModalOpen(true);
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const res = await storeApi.uploadProductImage(file);
      setForm((prev) => ({ ...prev, image_url: res.url }));
      setAlert({
        tone: 'success',
        text:
          res.storageMode === 'supabase-storage'
            ? 'Image uploaded to Supabase Storage.'
            : 'Image attached and optimized for product catalog.',
      });
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Image upload failed' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await storeApi.updateProduct(editing.id, form);
        setAlert({ tone: 'success', text: `Product ${form.product_name} updated.` });
      } else {
        await storeApi.createProduct(form);
        setAlert({ tone: 'success', text: `Product ${form.product_name} added.` });
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save product' });
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockModal) return;
    try {
      await storeApi.adjustProductStock(stockModal.id, parseInt(stockDelta, 10) || 0);
      setStockModal(null);
      setAlert({ tone: 'success', text: `Updated stock for ${stockModal.product_name}.` });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Stock adjustment failed' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await storeApi.deleteProduct(deleteTarget.id);
      setDeleteTarget(null);
      setAlert({ tone: 'info', text: 'Product removed from catalog.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await storeApi.importProductsCsv(text);
      setAlert({
        tone: 'success',
        text: `Imported/updated ${res.imported} product(s)${res.syncedToSupabase ? ' directly in Supabase!' : ' in local catalog.'}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ''}`,
      });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'CSV import failed' });
    }
  };

  const downloadCsv = (rowsToExport: Product[], filename: string) => {
    const headers = [
      'sku',
      'barcode',
      'product_name',
      'brand',
      'category',
      'model',
      'colour',
      'size',
      'material',
      'purchase_price',
      'selling_price',
      'gst_rate',
      'hsn_sac',
      'current_stock',
      'minimum_stock',
      'image_url',
      'description',
      'is_active',
    ];
    const csvRows = rowsToExport.map((p) => [
      p.sku,
      p.barcode,
      p.product_name,
      p.brand,
      p.category,
      p.model,
      p.colour,
      p.size,
      p.material,
      p.purchase_price,
      p.selling_price,
      p.gst_rate,
      p.hsn_sac,
      p.current_stock,
      p.minimum_stock,
      p.image_url,
      p.description,
      p.is_active,
    ]);
    const csv = buildCsvText(headers, csvRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadTemplate = () => {
    const sample: Product = {
      id: 'sample',
      sku: 'OPT-SAMPLE-01',
      barcode: '890123456',
      product_name: 'Titanium Round Frame',
      brand: 'Ray-Ban',
      category: 'Eyeglass Frames',
      model: 'RB-3447',
      colour: 'Gold',
      size: '50-21-145',
      material: 'Titanium',
      purchase_price: '1800.00',
      selling_price: '3600.00',
      gst_rate: '12.00',
      hsn_sac: '9003',
      current_stock: 15,
      minimum_stock: 4,
      image_url: '',
      description: 'Sample CSV product row — edit or add rows and import',
      is_active: true,
    };
    downloadCsv([sample], 'optivision-products-template.csv');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Products & Inventory</h1>
          <p className="text-xs text-slate-500">
            Optical catalog, product images, stock tracking & CSV sync {syncedCloud ? '(Synced with Supabase)' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={downloadTemplate}>
            <FileSpreadsheet className="h-4 w-4" /> CSV Template
          </Button>
          <Button size="sm" variant="secondary" onClick={() => downloadCsv(products, 'optivision-products.csv')}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          {canManage && (
            <>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvImport}
                className="hidden"
              />
              <Button size="sm" variant="secondary" onClick={() => csvInputRef.current?.click()}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Add Product
              </Button>
            </>
          )}
        </div>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card><p className="text-xs text-slate-500">Active Products</p><p className="mt-1 text-xl font-bold">{stats.activeCount}</p></Card>
        <Card><p className="text-xs text-slate-500">Total Stock Units</p><p className="mt-1 text-xl font-bold">{stats.totalUnits}</p></Card>
        <Card><p className="text-xs text-slate-500">Low / Out of Stock</p><p className="mt-1 text-xl font-bold text-amber-700">{stats.lowStock} / {stats.outOfStock}</p></Card>
        <Card><p className="text-xs text-slate-500">Catalog Retail Value</p><p className="mt-1 text-xl font-bold">{formatINR(stats.valuation)}</p></Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
            className="relative min-w-[220px] flex-1"
          >
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search SKU, barcode, brand, product name…"
              className={`${inputCls} pl-9`}
            />
          </form>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="ALL">All Categories</option>
            {PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="ALL">All Stock Status</option>
            <option value="IN_STOCK">In Stock</option>
            <option value="LOW">Low Stock</option>
            <option value="OUT">Out of Stock</option>
          </select>
          <Button size="sm" variant="secondary" onClick={load}>Search</Button>
        </div>

        {loading ? (
          <LoadingState label="Loading product catalog…" />
        ) : (
          <DataTable
            rows={products}
            emptyTitle="No products found"
            columns={[
              {
                key: 'img',
                header: 'Product',
                render: (p) => (
                  <div className="flex items-center gap-3">
                    {p.image_url ? (
                      <img src={p.image_url} alt={p.product_name} className="h-11 w-11 rounded-lg border border-slate-200 object-cover" />
                    ) : (
                      <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-slate-400">
                        <Package className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <p className="font-semibold text-slate-900">{p.product_name}</p>
                      <p className="text-xs text-slate-500">{p.sku} • {p.brand || 'Optical'} • {p.category}</p>
                    </div>
                  </div>
                ),
              },
              { key: 'spec', header: 'Model / Colour', render: (p) => <span className="text-xs text-slate-600">{[p.model, p.colour, p.size].filter(Boolean).join(' • ') || '—'}</span> },
              { key: 'price', header: 'Price & GST', align: 'right', render: (p) => <div><p className="font-semibold">{formatINR(p.selling_price)}</p><p className="text-[11px] text-slate-500">GST {parseFloat(p.gst_rate)}%</p></div> },
              {
                key: 'stk',
                header: 'Stock',
                render: (p) => {
                  const tone = p.current_stock <= 0 ? 'red' : p.current_stock <= p.minimum_stock ? 'amber' : 'emerald';
                  return <Badge tone={tone}>{p.current_stock} units</Badge>;
                },
              },
              {
                key: 'act',
                header: 'Actions',
                render: (p) =>
                  canManage ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => setStockModal(p)}>± Stock</Button>
                      <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(p)}>
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">View Only</span>
                  ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit Product — ${editing.sku}` : 'Add New Product'} size="lg">
        <form onSubmit={handleSaveProduct} className="space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {form.image_url ? (
              <img src={form.image_url} alt="Preview" className="h-20 w-20 rounded-lg border border-slate-200 object-cover bg-white" />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-slate-400">
                <ImagePlus className="h-6 w-6" />
              </div>
            )}
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5 text-blue-700" />
                  {uploadingImg ? 'Uploading Image…' : 'Add Product Image'}
                  <input type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
                </label>
                {form.image_url && (
                  <button type="button" onClick={() => setForm({ ...form, image_url: '' })} className="text-xs text-red-600 hover:underline">
                    Remove Image
                  </button>
                )}
              </div>
              <input
                value={form.image_url}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                placeholder="Or paste product image URL (https://...)"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Product Name" required>
              <input required value={form.product_name} onChange={(e) => setForm({ ...form, product_name: e.target.value })} className={inputCls} />
            </Field>
            <Field label="SKU" required>
              <input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Barcode">
              <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Brand">
              <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Category">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                {PRODUCT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Model">
              <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Colour">
              <input value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Size / Dimensions">
              <input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Material">
              <input value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Purchase Price (₹)">
              <input type="number" step="0.01" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Selling Price (₹)" required>
              <input required type="number" step="0.01" value={form.selling_price} onChange={(e) => setForm({ ...form, selling_price: e.target.value })} className={inputCls} />
            </Field>
            <Field label="GST %">
              <select value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: e.target.value })} className={inputCls}>
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </Field>
            <Field label="HSN / SAC">
              <input value={form.hsn_sac} onChange={(e) => setForm({ ...form, hsn_sac: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Current Stock">
              <input type="number" value={form.current_stock} onChange={(e) => setForm({ ...form, current_stock: parseInt(e.target.value, 10) || 0 })} className={inputCls} />
            </Field>
            <Field label="Minimum Stock Alert">
              <input type="number" value={form.minimum_stock} onChange={(e) => setForm({ ...form, minimum_stock: parseInt(e.target.value, 10) || 0 })} className={inputCls} />
            </Field>
          </div>

          <Field label="Description">
            <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} />
          </Field>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">{editing ? 'Update Product' : 'Save Product'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(stockModal)} onClose={() => setStockModal(null)} title={`Adjust Stock — ${stockModal?.product_name || ''}`} size="sm">
        <form onSubmit={handleAdjustStock} className="space-y-3">
          <p className="text-xs text-slate-600">Current Stock: <strong>{stockModal?.current_stock}</strong> units</p>
          <Field label="Quantity Change (+ to add, - to subtract)" required>
            <input type="number" required value={stockDelta} onChange={(e) => setStockDelta(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setStockModal(null)}>Cancel</Button>
            <Button type="submit">Apply Adjustment</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Product?"
        message={`Permanently delete "${deleteTarget?.product_name}" (${deleteTarget?.sku}) from the catalog?`}
        confirmLabel="Delete Product"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
