-- Fabricación: precio_fabrica (NETO) al valor de la fábrica según el
-- "Libro de formulas Enrique.xlsx" (precios con IVA ÷ 1,19, redondeados).
-- Columna derecha del libro (la completa). No toca: Cera Carnauba (la
-- compramos nosotros), fragancias (precio nuestro), maquila (valor nuestro),
-- precio_compra, lotes ni stock. Seguro de re-pegar.
update materias_primas set precio_fabrica = v.precio
from (values
  ('mp-agua',                     168),   -- 200 c/IVA
  ('mp-agua-destilada',           168),   -- 200 c/IVA
  ('c1794414788913516',          3445),   -- Silicona emulsionada 60%: 4.100 c/IVA
  ('mp-silicona-aminofuncional', 10241),  -- 12.187 c/IVA
  ('mp-amonio-cuaternario',      2437),   -- Cloruro de cetrimonio: 2.900 c/IVA
  ('mp-proside',                 2849),   -- Preservante/conservante: 3.390 c/IVA
  ('mp-acido-citrico',           6303),   -- 7.500 c/IVA
  ('mp-glicerina',               4958),   -- 5.900 c/IVA
  ('mp-alcohol-isopropilico',    3277),   -- 3.900 c/IVA
  ('mp-butilglicol',             5798)    -- 6.900 c/IVA
) as v(id, precio)
where materias_primas.id = v.id;
