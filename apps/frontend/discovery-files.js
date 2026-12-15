// Files for search engines and AI agents, generated on every build with the site's domain:
//   /robots.txt, /sitemap.xml, /llms.txt (https://llmstxt.org), /.well-known/ard.json (Agentic Resource Discovery).
// Edit the texts here; nothing has to be updated by hand after a deploy.

export const DEFAULT_SITE_ORIGIN = 'https://eriknar-shop.ru'

const UTM_PARAMS = 'utm_source&utm_medium&utm_campaign&utm_content&utm_term&yclid&gclid&fbclid&_openstat'

function robots(origin) {
  const rules = [
    'Allow: /',
    'Allow: /api/v1/catalog/',
    'Disallow: /admin',
    'Disallow: /api/',
    'Disallow: /docs',
  ]
  return [
    `# ErikNar — ${origin}/`,
    '',
    'User-agent: *',
    ...rules,
    '',
    'User-agent: Yandex',
    ...rules,
    `Clean-param: ${UTM_PARAMS} /`,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n')
}

function sitemap(origin, date) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url>',
    `    <loc>${origin}/</loc>`,
    `    <lastmod>${date}</lastmod>`,
    '    <changefreq>weekly</changefreq>',
    '    <priority>1.0</priority>',
    '  </url>',
    '</urlset>',
    '',
  ].join('\n')
}

function llms(origin) {
  return `# ErikNar

> ErikNar — российский производитель дизайнерских электрических полотенцесушителей. Сайт — каталог моделей: покупатель выбирает модель, размер, цвет корпуса, цвет панели и тип управления, видит цену комплектации и оставляет заявку, после чего менеджер связывается с ним.

Base URL: ${origin}/

- Сделано в России, гарантия 2 года, срок службы 10 лет.
- Безопасный нагрев до 60 °C, защита от перегрева и от влаги, порошковое покрытие, 5 матовых цветов.
- Монтаж настенный. Каждая модель комплектуется крючками, креплениями и выбранной панелью управления.
- Два типа управления: электронная панель (таймер на 2, 4 или 6 часов, три режима нагрева) и сенсорная панель (дисплей температуры, таймер).
- Индивидуальный заказ: особые размеры, форма или оттенок — обсуждение, эскиз и расчёт, производство и доставка.
- Цены и наличие меняются; актуальные данные отдаёт API каталога ниже. Цена в API — целое число в копейках (\`price_minor\`), валюта RUB.

## Каталог

- [Список моделей](api/v1/catalog/products): JSON, опубликованные модели с минимальной ценой; постранично, параметры \`page\` и \`page_size\` (1–100)
- [Описание API (OpenAPI)](openapi.json): схема публичного каталога; карточка модели — \`GET /api/v1/catalog/products/{slug}\`, в ней комплектации с размерами, цветами, типом управления, ценой, наличием и фото

## Как заказать

- [Сайт ErikNar](${origin}/): выбор комплектации и заявка; консультация и индивидуальный заказ — через форму на сайте
- Телефон: +7 909 664-01-01
- Почта: hello@eriknar.ru
`
}

function ard(origin) {
  const publisher = new URL(origin).hostname
  return `${JSON.stringify({
    entries: [
      {
        identifier: `urn:air:${publisher}:catalog:api`,
        displayName: 'Каталог полотенцесушителей ErikNar (JSON API)',
        description: 'Публичный каталог моделей: размеры, цвета корпуса и панели, типы управления, цены в копейках (RUB), наличие и фото.',
        type: 'application/json',
        url: `${origin}/api/v1/catalog/products`,
        tags: ['полотенцесушители', 'каталог', 'цены', 'catalog', 'heated towel rails'],
        representativeQueries: [
          'какие электрические полотенцесушители есть у ErikNar',
          'сколько стоит полотенцесушитель ErikNar 800×400 чёрный матовый',
          'какие цвета и размеры у моделей ErikNar',
        ],
      },
      {
        identifier: `urn:air:${publisher}:catalog:openapi`,
        displayName: 'ErikNar catalog API — OpenAPI',
        description: 'OpenAPI-описание публичного API каталога ErikNar.',
        type: 'application/vnd.oai.openapi+json',
        url: `${origin}/openapi.json`,
        tags: ['openapi', 'api'],
        representativeQueries: [
          'как получить карточку модели ErikNar через API',
          'описание API каталога ErikNar',
        ],
      },
      {
        identifier: `urn:air:${publisher}:site:llms`,
        displayName: 'ErikNar — описание для языковых моделей (llms.txt)',
        description: 'Краткое описание магазина, ассортимента, способов заказа и контактов в Markdown.',
        type: 'application/vnd.llms-txt+markdown',
        url: `${origin}/llms.txt`,
        tags: ['llms.txt', 'about'],
        representativeQueries: [
          'что такое ErikNar',
          'как заказать полотенцесушитель ErikNar',
        ],
      },
    ],
  }, null, 2)}\n`
}

export function discoveryFiles(origin, date = new Date().toISOString().slice(0, 10)) {
  return {
    'robots.txt': robots(origin),
    'sitemap.xml': sitemap(origin, date),
    'llms.txt': llms(origin),
    '.well-known/ard.json': ard(origin),
  }
}
