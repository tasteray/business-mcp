export type ForMeSnippetTarget = 'html' | 'shopify-liquid' | 'woocommerce-php' | 'react';
export type ForMeSnippetTargetInput = ForMeSnippetTarget | 'shopify' | 'woocommerce';

export interface ForMeSnippetInput {
  title: string;
  medium: string;
  description?: string;
  lang?: 'en' | 'pl';
  year?: string;
  url?: string;
  target: ForMeSnippetTargetInput;
}

export interface ForMeSnippetOutput {
  target: ForMeSnippetTarget;
  scriptUrl: string;
  snippet: string;
  notes: Array<string>;
}

const FORME_SCRIPT_URL = 'https://forme.tasteray.com/widget.js';

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeLiquidAttr(value: string): string {
  return escapeHtmlAttr(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
}

function escapeJsString(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\r', '')
    .replaceAll('\n', ' ');
}

function normalizeForMeTarget(target: ForMeSnippetTargetInput): ForMeSnippetTarget {
  if (target === 'shopify') return 'shopify-liquid';
  if (target === 'woocommerce') return 'woocommerce-php';
  return target;
}

export function generateForMeSnippet(input: ForMeSnippetInput): ForMeSnippetOutput {
  const title = input.title.trim();
  const medium = input.medium.trim();
  const description = input.description?.trim();
  const lang = input.lang ?? 'en';
  const year = input.year?.trim();
  const url = input.url?.trim();
  const target = normalizeForMeTarget(input.target);

  const notes: Array<string> = [
    'Script loads asynchronously (~16 KB gzipped, Shadow DOM isolated) from https://forme.tasteray.com/widget.js.',
    'Co-branded embed is $0 (no API key required; optional 50/50 affiliate CPS split for 100k+ monthly visit publishers). White-Label mode is 1 credit / session on Growth ($249/mo), Scale ($799/mo), and Enterprise (zero external TasteRay links, catalog-restricted fallback alternatives).',
    'data-tasteray-medium is required and accepts any non-empty value (e.g. product, book, movie, tv-series, computer-game, board-game).',
  ];

  if (!description || description.length < 100) {
    notes.push(
      'Tip: Descriptions of 100+ characters (or setting data-tasteray-url) produce sharper product-fit follow-up questions.'
    );
  }

  if (target === 'shopify-liquid') {
    const snippet = `{%- comment -%}
  TasteRay ForMe — "Is this for me?" product-page verdict widget
  Paste in sections/main-product.liquid below the Add to Cart button.
  Load the script once in layout/theme.liquid before </body>:
    <script src="${FORME_SCRIPT_URL}" defer></script>
{%- endcomment -%}
<div
  data-tasteray-feature="for-me"
  data-tasteray-title="{{ product.title | escape }}"
  data-tasteray-medium="${escapeLiquidAttr(medium)}"
  data-tasteray-description="{{ product.description | strip_html | truncate: 500 | escape }}"
  data-tasteray-url="{{ shop.url }}{{ product.url }}"
  data-tasteray-lang="${lang}"
></div>`;
    return { target, scriptUrl: FORME_SCRIPT_URL, snippet, notes };
  }

  if (target === 'woocommerce-php') {
    const snippet = `<?php
/**
 * TasteRay ForMe — "Is this for me?" WooCommerce product-page verdict widget
 * Add to your child theme's functions.php or a custom plugin.
 */
add_action('wp_enqueue_scripts', function () {
    if (is_product()) {
        wp_enqueue_script(
            'tasteray-forme-widget',
            '${FORME_SCRIPT_URL}',
            [],
            null,
            ['strategy' => 'defer', 'in_footer' => true]
        );
    }
});

add_action('woocommerce_after_add_to_cart_button', function () {
    global $product;
    if (!$product instanceof WC_Product) {
        return;
    }
    $description = wp_strip_all_tags($product->get_short_description() ?: $product->get_description());
    printf(
        '<div data-tasteray-feature="for-me" data-tasteray-title="%s" data-tasteray-medium="%s" data-tasteray-description="%s" data-tasteray-url="%s" data-tasteray-lang="%s"></div>',
        esc_attr($product->get_name()),
        esc_attr('${escapeJsString(medium)}'),
        esc_attr(mb_substr($description, 0, 500)),
        esc_url(get_permalink($product->get_id())),
        esc_attr('${lang}')
    );
});`;
    return { target, scriptUrl: FORME_SCRIPT_URL, snippet, notes };
  }

  if (target === 'react') {
    const snippet = `import { useEffect } from 'react';

interface ForMeWidgetProps {
  title?: string;
  medium?: string;
  description?: string;
  lang?: 'en' | 'pl';
  year?: string;
  url?: string;
}

export function TasteRayForMeWidget({
  title = '${escapeJsString(title)}',
  medium = '${escapeJsString(medium)}',
  description = '${escapeJsString(description ?? '')}',
  lang = '${lang}',
  year = ${year ? `'${escapeJsString(year)}'` : 'undefined'},
  url = ${url ? `'${escapeJsString(url)}'` : 'undefined'},
}: ForMeWidgetProps) {
  useEffect(() => {
    if (document.querySelector('script[src="${FORME_SCRIPT_URL}"]')) {
      return;
    }
    const script = document.createElement('script');
    script.src = '${FORME_SCRIPT_URL}';
    script.defer = true;
    document.head.appendChild(script);
  }, []);

  return (
    <div
      data-tasteray-feature="for-me"
      data-tasteray-title={title}
      data-tasteray-medium={medium}
      data-tasteray-description={description || undefined}
      data-tasteray-lang={lang}
      data-tasteray-year={year}
      data-tasteray-url={url}
    />
  );
}`;
    return { target, scriptUrl: FORME_SCRIPT_URL, snippet, notes };
  }

  const attrs = [
    `  data-tasteray-feature="for-me"`,
    `  data-tasteray-title="${escapeHtmlAttr(title)}"`,
    `  data-tasteray-medium="${escapeHtmlAttr(medium)}"`,
  ];
  if (description) {
    attrs.push(`  data-tasteray-description="${escapeHtmlAttr(description)}"`);
  }
  attrs.push(`  data-tasteray-lang="${lang}"`);
  if (year) {
    attrs.push(`  data-tasteray-year="${escapeHtmlAttr(year)}"`);
  }
  if (url) {
    attrs.push(`  data-tasteray-url="${escapeHtmlAttr(url)}"`);
  }

  const snippet = `<script src="${FORME_SCRIPT_URL}" defer></script>

<div
${attrs.join('\n')}
></div>`;

  return { target: 'html', scriptUrl: FORME_SCRIPT_URL, snippet, notes };
}
