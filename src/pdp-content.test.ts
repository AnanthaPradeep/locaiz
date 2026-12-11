import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PdpDescription } from "./pdp-content";

test("a long product description is displayed in full on first render",()=>{
  const description = "Handwoven to order using natural fibres. ".repeat(20) + "Care instructions are included.";
  const markup = renderToStaticMarkup(createElement(PdpDescription,{text:description}));
  expect(markup).toBe('<p class="pdp-description">' + description + '</p>');
});
