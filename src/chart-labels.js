export function hideOverlappingLabels(chart, selector) {
  const bounds = chart.getBoundingClientRect();
  const hidden = [];
  let previousRight = bounds.left - 4;

  for (const label of chart.querySelectorAll(selector)) {
    const { left, right } = label.getBoundingClientRect();
    if (left < previousRight + 4 || right > bounds.right) {
      hidden.push(label);
    } else {
      previousRight = right;
    }
  }

  for (const label of hidden) label.setAttribute('visibility', 'hidden');
}

export function observeChartWidth(container, render) {
  let previousWidth = container.clientWidth;
  const observer = new ResizeObserver(() => {
    const width = container.clientWidth;
    if (!width || width === previousWidth) return;
    previousWidth = width;
    render();
  });
  observer.observe(container);
}
