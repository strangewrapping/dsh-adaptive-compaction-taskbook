function runs = sc_eval_items(items, p)
%SC_EVAL_ITEMS Evaluate an adaptive candidate on materialized paired items.
cfg = struct('name', 'candidate', 'adaptive', true, 'alphaTenths', 0, 'rhoTenths', 0, 'p', p);
runs = [];
for i = 1:numel(items)
  r = sc_simulate(items(i).tasks, cfg, items(i).model);
  r.seed = items(i).seed;
  runs = [runs; r]; %#ok<AGROW>
end
end
