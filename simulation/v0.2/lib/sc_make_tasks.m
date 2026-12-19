function tasks = sc_make_tasks(scenario, n, seed, model)
%SC_MAKE_TASKS Deterministic synthetic tasks for M0 and frozen X variants.
stream = RandStream('mt19937ar', 'Seed', seed);
tasks = struct('id', {}, 'D', {}, 'weights', {});
for i = 1:n
  switch scenario
    case 'small_mixed'
      u = rand(stream);
      switch model.demandVariant
        case 'concentrated', pLow = 0.82; pMid = 0.14;
        case 'dispersed', pLow = 0.70; pMid = 0.24;
        otherwise, pLow = 0.78; pMid = 0.18;
      end
      if u < pLow
        D = 2200 + rand(stream) * 23000;
      elseif u < pLow + pMid
        D = 175000 + rand(stream) * 85000;
      else
        D = 300000 + rand(stream) * 170000;
      end
    case 'high_demand'
      switch model.demandVariant
        case 'concentrated', sigma = 0.34;
        case 'dispersed', sigma = 0.50;
        otherwise, sigma = 0.42;
      end
      D = exp(log(520000) + sigma * randn(stream));
      D = min(1300000, max(270000, D));
    otherwise
      error('sc:unknownScenario', 'unknown scenario');
  end
  D = max(1000, round(D));
  nr = max(2, ceil(D / model.chunkTarget));
  w = -log(max(rand(stream, nr, 1), 1e-15));
  w = w / sum(w);
  tasks(i).id = i; tasks(i).D = D; tasks(i).weights = w;
end
end
