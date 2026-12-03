import { useId, useMemo, useState } from 'react';
import { activeProducts } from '../../shared/catalogue';
import type { CatalogueProduct } from '../../shared/types';
import { fieldId, useForm } from '../state/FormContext';
import { describedBy, FieldShell } from './fields';

/** Searchable product picker (WAI-ARIA combobox). Free text is allowed for products not in the list. */
export function ProductCombobox() {
  const { form, config, errors, update } = useForm();
  const path = 'surface.productName';
  const products = useMemo(() => activeProducts(config.catalogue), [config.catalogue]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const value = form.surface.productName;
  const error = errors[path];
  const q = value.trim().toLowerCase();
  const selected = products.find((p) => p.id === form.surface.productId);
  const matches = (selected && selected.name === value
    ? products
    : products.filter((p) => p.name.toLowerCase().includes(q) || (p.code ?? '').toLowerCase().includes(q))
  ).slice(0, 50);

  const choose = (p: CatalogueProduct) => {
    update((f) => ({
      ...f,
      surface: { ...f.surface, productId: p.id, productName: p.name, productCode: p.code ?? f.surface.productCode },
    }));
    setOpen(false);
  };

  const type = (text: string) => {
    update((f) => {
      const exact = products.find((p) => p.name.toLowerCase() === text.trim().toLowerCase());
      return {
        ...f,
        surface: {
          ...f.surface,
          productName: text,
          productId: exact ? exact.id : '',
          productCode: exact ? exact.code ?? f.surface.productCode : f.surface.productId ? '' : f.surface.productCode,
        },
      };
    });
    setOpen(true);
    setActive(0);
  };

  const hint = 'Start typing to search the Artizia collection by name or code.';
  return (
    <FieldShell path={path} label="Product name / colour" required hint={hint}>
      <div className="combo">
        <input
          id={fieldId(path)}
          className="input"
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(path, hint, error)}
          autoComplete="off"
          value={value}
          maxLength={200}
          placeholder="Search products…"
          onChange={(e) => type(e.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter' && open && matches[active]) { e.preventDefault(); choose(matches[active]); }
            else if (e.key === 'Escape') setOpen(false);
          }}
        />
        {open && (
          <ul className="combo__list" id={listId} role="listbox" aria-label="Artizia products">
            {matches.length === 0 && (
              <li className="combo__empty" role="presentation">No match in our list. We will record &ldquo;{value.trim()}&rdquo; exactly as you typed it.</li>
            )}
            {matches.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="combo__option"
                onMouseDown={(e) => { e.preventDefault(); choose(p); }}
                onMouseEnter={() => setActive(i)}
              >
                <span>{p.name}</span>
                {p.code && <span className="combo__code">{p.code}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </FieldShell>
  );
}
