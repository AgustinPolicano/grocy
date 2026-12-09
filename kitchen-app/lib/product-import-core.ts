const ALLOWED_DOMAINS = [
  "mercadolibre.com.ar",
  "mercadolibre.com",
  "coto.com.ar",
  "carrefour.com.ar",
  "supermercadosdia.com.ar",
  "jumbo.com.ar",
  "disco.com.ar",
  "vea.com.ar",
  "changomas.com.ar",
];
const MAX_HTML_BYTES = 4_000_000;
const MAX_REDIRECTS = 4;

interface ProductMetadata {
  name: string;
  price: number | null;
  currency: string | null;
  image: string | null;
  brand: string | null;
  description: string | null;
  barcode: string | null;
  category: string | null;
}

function isAllowedUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (!url.port || url.port === "443") &&
      !url.username &&
      !url.password &&
      ALLOWED_DOMAINS.some(
        (domain) =>
          url.hostname === domain || url.hostname.endsWith(`.${domain}`),
      )
    );
  } catch {
    return false;
  }
}

async function fetchProductPage(initialUrl: string) {
  let currentUrl = initialUrl;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    if (!isAllowedUrl(currentUrl)) {
      throw new Error("El enlace debe ser de Mercado Libre o un supermercado argentino.");
    }

    const response = await fetch(currentUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent":
          "Mozilla/5.0 (compatible; MiCocinaProductImporter/1.0)",
      },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirectCount === MAX_REDIRECTS) {
        throw new Error("El enlace redirige demasiadas veces.");
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error("La tienda no dejó leer la página del producto.");
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/html")) {
      throw new Error("El enlace no parece ser una página de producto.");
    }

    const declaredLength = Number(response.headers.get("content-length"));
    if (declaredLength > MAX_HTML_BYTES) {
      throw new Error("La página es demasiado grande para importarla.");
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error("La tienda devolvió una página vacía.");

    const chunks: Uint8Array[] = [];
    let bytesRead = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_HTML_BYTES) {
        await reader.cancel();
        throw new Error("La página es demasiado grande para importarla.");
      }
      chunks.push(value);
    }

    const page = new Uint8Array(bytesRead);
    let offset = 0;
    for (const chunk of chunks) {
      page.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(page);
  }

  throw new Error("No se pudo seguir el enlace del producto.");
}

function decodeHtml(value: string) {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16)),
    )
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10)),
    )
    .replace(/\s+/g, " ")
    .trim();
}

function attributes(tag: string) {
  const values: Record<string, string> = {};
  const attributePattern =
    /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(attributePattern)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return values;
}

function readMetaTags(html: string) {
  const values = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const key = (attrs.property ?? attrs.name ?? "").toLowerCase();
    const value = attrs.content?.trim();
    if (key && value) values.set(key, decodeHtml(value));
  }
  return values;
}

function readCotoProduct(html: string) {
  const productTag = html.match(/<[^>]+data-cnstrc-product-detail[^>]*>/i)?.[0];
  const productAttributes = productTag ? attributes(productTag) : {};
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const image = html.match(
    /<img\b[^>]*class=["'][^"']*\bimage\b[^"']*["'][^>]*>/i,
  )?.[0];
  const imageAttributes = image ? attributes(image) : {};
  const barcode = html.match(/\bEAN:\s*([0-9]{8,14})/i)?.[1] ?? null;
  const brand =
    html.match(/<span\b[^>]*>\s*MARCA\s*<\/span>\s*:\s*([^<]+)/i)?.[1] ??
    null;
  const description = html.match(
    /class=["'][^"']*\bpdp-description\b[^"']*["'][^>]*>[\s\S]*?<p\b[^>]*>([\s\S]*?)<\/p>/i,
  )?.[1];

  return {
    name:
      productAttributes["data-cnstrc-item-name"] ??
      (heading ? decodeHtml(heading) : null),
    price: parsePrice(productAttributes["data-cnstrc-item-price"]),
    image: imageAttributes.src ?? null,
    barcode,
    brand: brand ? decodeHtml(brand) : null,
    description: description ? decodeHtml(description).slice(0, 500) : null,
  };
}

async function fetchCotoProduct(value: string): Promise<ProductMetadata> {
  const sourceUrl = new URL(value);
  const apiUrl = new URL(
    `/sitios/cdigi${sourceUrl.pathname}`,
    "https://www.coto.com.ar",
  );
  apiUrl.search = "format=json&pushSite=CotoDigital";

  const response = await fetch(apiUrl, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; MiCocinaProductImporter/1.0)",
      Referer: "https://www.coto.com.ar/",
    },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error("Coto no devolvió los datos de ese producto.");
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error("Coto no devolvió los datos del producto.");
  }

  const text = await response.text();
  if (text.length > MAX_HTML_BYTES) {
    throw new Error("La respuesta de Coto es demasiado grande.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("No pude leer los datos del producto de Coto.");
  }

  const record = (
    payload as {
      contents?: Array<{
        Main?: Array<{
          record?: { attributes?: Record<string, unknown> };
          "json-ld"?: string;
          breadcrumbsConstructor?: Array<{ label?: string }>;
        }>;
      }>;
    }
  )?.contents?.[0]?.Main?.[0];
  const attrs = record?.record?.attributes ?? {};
  const attribute = (key: string) => {
    const value = attrs[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const category =
    record?.breadcrumbsConstructor
      ?.map((breadcrumb) => breadcrumb.label?.trim())
      .filter((label): label is string => Boolean(label && label !== "Inicio"))
      .at(-1) ??
    (typeof attribute("product.category") === "string"
      ? String(attribute("product.category"))
      : null);

  let structured: Record<string, unknown> = {};
  if (record?.["json-ld"]) {
    try {
      structured = JSON.parse(record["json-ld"]) as Record<string, unknown>;
    } catch {
      // Product attributes below are still usable if the JSON-LD is invalid.
    }
  }

  const name =
    (typeof structured.name === "string" && structured.name) ||
    (typeof attribute("product.displayName") === "string" &&
      String(attribute("product.displayName"))) ||
    (typeof attribute("sku.displayName") === "string" &&
      String(attribute("sku.displayName")));
  if (!name) {
    throw new Error("No encontré el producto en ese link de Coto.");
  }

  const offer = structured.offers as
    | { price?: string | number; priceCurrency?: string }
    | undefined;
  let promotionalPrice: number | null = null;
  const discountsValue = attribute("product.dtoDescuentos");
  if (typeof discountsValue === "string") {
    try {
      const discounts = JSON.parse(discountsValue) as Array<
        Record<string, unknown>
      >;
      promotionalPrice = parsePrice(
        discounts[0]?.precioDesc ?? discounts[0]?.precioDescuento,
      );
    } catch {
      // Keep the standard price when Coto returns malformed discount data.
    }
  }
  const image =
    parseImage(structured.image) ??
    parseImage(attribute("product.largeImage.url")) ??
    parseImage(attribute("product.mediumImage.url"));
  const brandValue = structured.brand;
  const brand =
    (typeof brandValue === "object" &&
      brandValue !== null &&
      "name" in brandValue &&
      typeof brandValue.name === "string" &&
      brandValue.name) ||
    (typeof attribute("product.brand") === "string"
      ? String(attribute("product.brand"))
      : null);

  return {
    name: name.slice(0, 100),
    price:
      promotionalPrice ??
      parsePrice(offer?.price) ??
      parsePrice(attribute("sku.activePrice")) ??
      parsePrice(attribute("sku.referencePrice")),
    currency: offer?.priceCurrency ?? "ARS",
    image,
    brand,
    description:
      (typeof structured.description === "string" &&
        decodeHtml(structured.description).slice(0, 500)) ||
      (typeof attribute("product.description") === "string"
        ? decodeHtml(String(attribute("product.description"))).slice(0, 500)
        : null),
    barcode:
      typeof attribute("product.eanPrincipal") === "string"
        ? String(attribute("product.eanPrincipal"))
        : null,
    category,
  };
}

function jsonLdProducts(html: string): Record<string, unknown>[] {
  const products: Record<string, unknown>[] = [];
  for (const match of html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const parsed: unknown = JSON.parse(match[1]);
      const visit = (value: unknown) => {
        if (Array.isArray(value)) {
          value.forEach(visit);
          return;
        }
        if (typeof value !== "object" || value === null) return;
        const record = value as Record<string, unknown>;
        const type = record["@type"];
        if (
          type === "Product" ||
          (Array.isArray(type) && type.includes("Product"))
        ) {
          products.push(record);
        }
        if (record["@graph"]) visit(record["@graph"]);
      };
      visit(parsed);
    } catch {
      // Ignore invalid JSON-LD and continue using the other metadata.
    }
  }
  return products;
}

function parsePrice(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let normalized = String(value).replace(/[^\d.,-]/g, "");
  const lastComma = normalized.lastIndexOf(",");
  const lastDot = normalized.lastIndexOf(".");
  if (lastComma > lastDot) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (lastDot >= 0) {
    normalized = normalized.replace(/,/g, "");
  }
  const price = Number(normalized);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function parseImage(value: unknown) {
  const candidate = Array.isArray(value)
    ? value[0]
    : typeof value === "object" && value !== null && "url" in value
      ? value.url
      : value;
  if (typeof candidate !== "string") return null;
  try {
    const imageUrl = new URL(candidate);
    return imageUrl.protocol === "https:" && !imageUrl.username && !imageUrl.password
      ? imageUrl.toString()
      : null;
  } catch {
    return null;
  }
}

function extractProductMetadata(html: string): ProductMetadata {
  const meta = readMetaTags(html);
  const cotoProduct = readCotoProduct(html);
  const products = jsonLdProducts(html);
  const product = products[0];
  const offer = Array.isArray(product?.offers)
    ? (product.offers[0] as Record<string, unknown> | undefined)
    : (product?.offers as Record<string, unknown> | undefined);

  const name = decodeHtml(
    String(
      cotoProduct.name ??
        product?.name ??
        meta.get("og:title") ??
        meta.get("twitter:title") ??
        html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
        "",
    ),
  )
    .replace(/\s*[|·-]\s*(Mercado Libre|MercadoLibre|Supermercados Vea:.*|Coto:.*).*$/i, "")
    .trim();

  const price =
    cotoProduct.price ??
    parsePrice(offer?.price ?? offer?.lowPrice) ??
    parsePrice(meta.get("product:price:amount")) ??
    parsePrice(meta.get("og:price:amount"));
  const currency =
    (typeof offer?.priceCurrency === "string" && offer.priceCurrency) ||
    meta.get("product:price:currency") ||
    meta.get("og:price:currency") ||
    null;
  const image =
    parseImage(cotoProduct.image) ??
    parseImage(product?.image) ??
    parseImage(meta.get("og:image"));
  const brandValue = product?.brand;
  const brand =
    cotoProduct.brand ??
    (typeof brandValue === "string"
      ? brandValue
      : typeof brandValue === "object" &&
          brandValue !== null &&
          "name" in brandValue &&
          typeof brandValue.name === "string"
        ? brandValue.name
        : null);
  const descriptionValue =
    product?.description ?? meta.get("og:description") ?? meta.get("description");
  const description =
    cotoProduct.description ??
    (typeof descriptionValue === "string"
      ? decodeHtml(descriptionValue).slice(0, 500)
      : null);
  const barcode =
    [cotoProduct.barcode, product?.gtin, product?.gtin8, product?.gtin12, product?.gtin13, product?.gtin14]
      .find((value) => typeof value === "string" || typeof value === "number");

  if (
    !name ||
    /^(mercado libre|mercadolibre|coto(?::|$)|supermercados vea(?::|$))$/i.test(
      name,
    )
  ) {
    throw new Error("No encontré el nombre. Probá con otro link o escribilo a mano.");
  }

  return {
    name: name.slice(0, 100),
    price,
    currency,
    image,
    brand,
    description,
    barcode: barcode == null ? null : String(barcode),
    category: null,
  };
}

export async function importProductFromUrl(value: string) {
  if (value.length > 2048 || !isAllowedUrl(value)) {
    throw new Error("Pegá un link HTTPS de Mercado Libre o de un supermercado argentino.");
  }
  const url = new URL(value);
  if (
    (url.hostname === "coto.com.ar" || url.hostname.endsWith(".coto.com.ar")) &&
    url.pathname.startsWith("/productos/")
  ) {
    return fetchCotoProduct(value);
  }
  return extractProductMetadata(await fetchProductPage(value));
}
