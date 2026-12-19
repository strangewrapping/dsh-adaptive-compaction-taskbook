function [items, runsOfficial] = sc_make_suite(model, pIds, seeds)
%SC_MAKE_SUITE Materialize paired workloads and official reference runs once.
scenarios = {'small_mixed', 'high_demand'};
items = struct('scenario', {}, 'pid', {}, 'seed', {}, 'tasks', {}, 'model', {});
runsOfficial = [];
offCfg = struct('name', 'official', 'adaptive', false, 'alphaTenths', 800, 'rhoTenths', 160, 'p', []);
for si = 1:numel(scenarios)
  for seed = seeds
    baseTasks = sc_make_tasks(scenarios{si}, 140, seed, model);
    for pi = 1:numel(pIds)
      [tasks, m] = sc_apply_perturb(baseTasks, model, pIds{pi});
      r = sc_simulate(tasks, offCfg, m);
      items(end+1,1) = struct('scenario', scenarios{si}, 'pid', pIds{pi}, 'seed', seed, 'tasks', tasks, 'model', m); %#ok<AGROW>
      r.scenario = scenarios{si}; r.pid = pIds{pi}; r.seed = seed;
      runsOfficial = [runsOfficial; r]; %#ok<AGROW>
    end
  end
end
end
