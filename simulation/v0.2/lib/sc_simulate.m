function r = sc_simulate(tasks, cfg, model)
%SC_SIMULATE Run one strategy on an already-materialized task sequence.
% Adaptive candidates use cfg.p. Fixed/official use cfg.alphaTenths/rhoTenths.
W = model.W; O = model.O; H = model.H;
Tref = min(floor(0.80 * W), W - O - H);
if cfg.adaptive
  st = sc_init(cfg.p);
end
nodes = zeros(1, 0);
totalCost = 0; carryCost = 0; summaryCost = 0;
summaries = 0; calls = 0; pressureArea = 0;
interruptedTasks = 0; truncatedNoRange = 0;
effectiveThresholdSum = 0; retentionSum = 0; decisionPoints = 0;
highT = 0; highR = 0; highPoints = 0; highRMin = inf; highRMax = -inf;
for ti = 1:numel(tasks)
  g = 0; interrupted = false; taskSummaries = 0;
  chunks = tasks(ti).weights * tasks(ti).D;
  chunks(end) = tasks(ti).D - sum(chunks(1:end-1));
  for j = 1:numel(chunks)
    P = model.baselineTokens + sum(nodes);
    if cfg.adaptive
      [dec, st] = sc_evaluate(st, g, W, O, model, cfg.p);
      T = dec.T; R = dec.R;
      if isempty(T) || dec.fallback
        T = floor(min(W * 0.80, W - O - H));
        R = floor((W - O) * 0.16);
      end
    else
      T = floor(min(W * cfg.alphaTenths / 1000, W - O - H));
      R = floor((W - O) * cfg.rhoTenths / 1000);
    end
    effectiveThresholdSum = effectiveThresholdSum + T / W;
    retentionSum = retentionSum + R; decisionPoints = decisionPoints + 1;
    if T >= Tref
      highT = highT + T / W; highR = highR + R; highPoints = highPoints + 1;
      highRMin = min(highRMin, R); highRMax = max(highRMax, R);
    end
    while P >= T
      if isempty(nodes), break; end
      tailLen = 0; tailSum = 0;
      for k = numel(nodes):-1:1
        if tailSum >= R, break; end
        tailSum = tailSum + nodes(k); tailLen = tailLen + 1;
      end
      oldCount = numel(nodes) - tailLen;
      if oldCount < 1
        truncatedNoRange = truncatedNoRange + 1; break;
      end
      oldSum = sum(nodes(1:oldCount));
      q = min(model.maxSummaryTokens, ceil(model.summaryScale * (model.summaryBaseTokens + model.summaryGamma * oldSum)));
      qFramed = q + model.framingTokens;
      if qFramed >= oldSum
        truncatedNoRange = truncatedNoRange + 1; break;
      end
      sInput = P + model.summaryInstructionTokens;
      summaryCarry = local_effectiveCarry(sInput, model);
      scost = model.summaryWeight * (sInput * summaryCarry + q);
      summaryCost = summaryCost + scost;
      totalCost = totalCost + scost;
      nodes = [qFramed, nodes(oldCount+1:end)];
      summaries = summaries + 1; interrupted = true; taskSummaries = taskSummaries + 1;
      P = model.baselineTokens + sum(nodes);
    end
    callCarry = model.carryWeight * local_effectiveCarry(P, model);
    cost = P * callCarry;
    carryCost = carryCost + cost; totalCost = totalCost + cost;
    calls = calls + 1; pressureArea = pressureArea + P;
    nodes(end+1) = chunks(j);
    g = g + chunks(j);
  end
  if interrupted, interruptedTasks = interruptedTasks + 1; end
  if cfg.adaptive
    st = sc_settle(st, g, W, O, model, cfg.p, numel(chunks), taskSummaries, true);
  end
end
if highPoints > 0
  meanHighT = highT / highPoints; meanHighR = highR / highPoints;
else
  meanHighT = NaN; meanHighR = NaN; highRMin = NaN; highRMax = NaN;
end
r = struct('totalCost', totalCost, 'carryCost', carryCost, 'summaryCost', summaryCost, ...
  'summaries', summaries, 'calls', calls, 'avgActiveTokens', pressureArea / calls, ...
  'meanEffectiveThresholdRatio', effectiveThresholdSum / decisionPoints, ...
  'meanRetentionBudget', retentionSum / decisionPoints, ...
  'meanHighModeThresholdRatio', meanHighT, 'meanHighModeRetention', meanHighR, ...
  'highRetentionMin', highRMin, 'highRetentionMax', highRMax, ...
  'highModeDecisionPoints', highPoints, 'interruptedTasks', interruptedTasks, ...
  'tasks', numel(tasks), 'interruptedTaskRatio', interruptedTasks / numel(tasks), ...
  'unresolvedNoRange', truncatedNoRange);
end

function f = local_effectiveCarry(P, model)
share = min(model.cacheShareCap, model.cacheBaseShare + model.cachePressureGain * P / model.W);
f = (1 - share) + share * model.cacheReadPrice;
end
