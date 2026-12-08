# ¿Se pueden asignar las categorías con IA? (investigación, sin implementar)

**Respuesta corta: sí, gratis y sin salir de Cloudflare**, usando **Workers AI** desde el mismo Email Worker. Recomiendo un modelo **híbrido**: las reglas de `src/filters.ts` deciden primero y la IA solo clasifica lo que acabe en "otros".

## 1. Qué se usaría

- **Workers AI**: modelos que se llaman desde el Worker con un binding (`env.AI.run(...)`). No hace falta otra cuenta ni otra API key.
- En el plan gratis tienes **10.000 "Neurons" al día** gratis. Se reinician a las 00:00 UTC. En el plan Free, si se acaban, las llamadas fallan; **no se cobra nada**.
- Modelos adecuados (texto corto → una palabra):

| Modelo | Neurons por 1M tokens (entrada / salida) | Comentario |
|---|---|---|
| `@cf/meta/llama-3.1-8b-instruct-fp8-fast` | 4.119 / 34.868 | **Recomendado**: entiende bien el español y cuesta casi lo mismo que uno de 3B |
| `@cf/meta/llama-3.2-3b-instruct` | 4.625 / 30.475 | Alternativa algo más floja |
| `@cf/meta/llama-3.2-1b-instruct` | 2.457 / 18.252 | El más barato, pero falla más con correos ambiguos |
| `@cf/baai/bge-m3` (embeddings) | 1.075 | Para un clasificador por similitud (ver opción B) |

Fuente: [precios de Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/).

## 2. Cuánto cuesta por correo

Para clasificar se envían unas instrucciones (unos 150 tokens) más el remitente, el asunto y los primeros 1.500 caracteres del cuerpo. En total son unos **700 tokens de entrada y unos 5 de salida** (la palabra de la categoría).

- Con Llama 3.1 8B: 700 × 4.119 / 1M + 5 × 34.868 / 1M ≈ **3,1 neurons por correo** → unos **3.200 correos al día gratis**.
- Si la IA solo clasifica los correos que las reglas dejan en "otros" (por ejemplo, la mitad), el margen se duplica.
- Para un buzón personal (decenas de correos al día) se usa menos del 2 % del cupo gratis.

## 3. ¿Y el límite de 10 ms de CPU?

No es problema. Según los [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/), *el tiempo esperando peticiones de red (fetch, bases de datos, bindings) no cuenta como CPU*. La inferencia corre en las GPU de Cloudflare: el Worker solo prepara el texto y espera la respuesta, así que consume menos de 1 ms de CPU. El límite que sí importa es el de 50 subpeticiones por invocación, y aquí solo se hace 1 más.

Latencia: entre 0,3 y 2 s más por correo, lo cual no afecta a la entrega SMTP.

## 4. Privacidad

Según [la política de datos de Workers AI](https://developers.cloudflare.com/workers-ai/platform/privacy/):
- *"Cloudflare does not use Customer Content processed by Workers AI to train AI models."*
- *"Zero data retention"*: entradas y salidas no se guardan una vez generada la respuesta (salvo que actives logs o caché en AI Gateway).
- Tus correos ya pasan por Cloudflare (Email Routing, D1), así que no se añade ningún tercero nuevo. **No** recomiendo mandar los correos a OpenAI u otros proveedores externos: tendrías un tercero más leyendo tu correo.

Medidas extra que pondría:
- Enviar solo remitente, asunto y un trozo del cuerpo; nunca adjuntos.
- No pasar a la IA los correos que las reglas ya han marcado como "verificaciones", porque llevan códigos y enlaces de acceso.
- No escribir el contenido del correo en los logs (`console.log`).

## 5. Diseño recomendado (opción A: LLM + reglas)

```
correo → reglas de filters.ts ──(categoría clara)──▶ guardar
                 │
                 └─(otros)──▶ Workers AI (8B) ──▶ validar respuesta ──▶ guardar
                                       │ error / cupo agotado / respuesta rara
                                       └──────────────▶ 'otros'
```

1. Añadir a `wrangler.toml`: `[ai] binding = "AI"`.
2. Un archivo `src/ai.ts` de unas 50 líneas: un prompt con las 6 categorías, una breve descripción de cada una, y una respuesta en una sola palabra. Se comprueba que la respuesta esté en la lista; si no, se queda en "otros".
3. Columna nueva `category_source` (`regla` | `ia` | `manual`) para ver en "Detalles" quién decidió.
4. **Aprender de tus correcciones**: cuando cambias la categoría a mano en el buzón, se guarda como `manual`. El prompt incluye como ejemplos tus últimas 10 o 20 correcciones (remitente → categoría), así la IA aprende tu criterio sin entrenar nada.
5. Variable `AI_CATEGORIES = "on" | "off"` para activarla o desactivarla sin tocar código.

Coste extra en D1: ninguno, porque la categoría se calcula antes del `INSERT`.

## Opción B: embeddings (más barata, más trabajo)

Calcular un embedding (`bge-m3`, unos 0,5 neurons por correo) y compararlo con ejemplos ya etiquetados de cada categoría. Es más barata y más estable, pero necesita guardar vectores (en D1 o en Vectorize) y tener ejemplos de cada categoría desde el principio. Para un buzón personal, la opción A da mejores resultados con menos código.

## Riesgos y limitaciones

- Un modelo pequeño se equivoca a veces con correos ambiguos (por ejemplo, un "pedido" de un cliente: ¿trabajo o compras?). Por eso las reglas van primero y siempre puedes corregirlo a mano.
- Si el cupo diario se agota o Workers AI falla, el correo se guarda igual, en "otros". La IA nunca debe hacer que se pierda un correo.
- Los precios y cupos de Workers AI pueden cambiar. Revisa la página de precios antes de activarlo.

## Recomendación

Primero usaría solo las reglas 1–2 semanas y corregiría a mano lo que salga mal: eso ya resuelve la mayoría de casos. Si "otros" se llena de cosas que deberían tener categoría, activaría la **opción A con Llama 3.1 8B solo para lo que queda en "otros"**, con tus correcciones como ejemplos. El coste es 0 €, el impacto en CPU es despreciable y los datos no salen de Cloudflare.
