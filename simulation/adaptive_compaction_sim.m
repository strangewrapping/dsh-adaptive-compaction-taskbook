%% Adaptive Compaction deterministic cost-model simulation (MATLAB R2024a)
% Model boundary: this is a scalar synthetic workload model, not a language
% model quality benchmark and not measured provider billing. All random
% streams use explicit seeds. The four required strategies share identical
% task demand and round chunks. Calibration changes only documented policy
% parameters, never acceptance thresholds.

clear variables;
outDir = fullfile(fileparts(mfilename('fullpath')), 'output');
if ~exist(outDir, 'dir'), mkdir(outDir); end

W = 1048576; O = 256000; H = 65536;
model = struct('W', W, 'O', O, 'H', H, ...
  'baselineTokens', 28000, 'chunkTarget', 10000, ...
  'summaryBaseTokens', 500, 'summaryGamma', 0.055, 'framingTokens', 320, ...
  'maxSummaryTokens', 48000, 'summaryInstructionTokens', 420, ...
  'cacheReadPrice', 0.28, 'cacheBaseShare', 0.30, 'cachePressureGain', 0.50, ...
  'cacheShareCap', 0.85, 'carryWeight', 1.0, 'summaryWeight', 1.0);

adaptiveParams = struct('xLo', 0.05, 'xHi', 0.30, 'warmupTasks', 4, ...
  'theta', 0.50, 'gminAbs', 8192, 'windowFloorRatio', 0.03, ...
  'deltaUpTenths', 5, 'maxAlphaDownTenths', 20, 'maxRhoDownTenths', 10);

configs = struct( ...
  'name', {'official', 'fixed_40_10', 'fixed_70_20', 'adaptive'}, ...
  'adaptive', {false, false, false, true}, ...
  'alphaTenths', {800, 400, 700, 550}, ...
  'rhoTenths', {160, 100, 200, 150});

% Development calibration uses the deterministic author-explored grids below.
% These grids were iterated during exploration; no third-party timestamp
% establishes that they preceded inspection of results.
candidateGrid = buildCandidateGrid();
mainSeeds = [104729 130363 155921];
scenarios = {'small_mixed', 'high_demand'};

% ---------- Main comparison: three seeds, report mean and per-seed range ----------
mainRows = {};
for si = 1:numel(scenarios)
  scenario = scenarios{si};
  for ci = 1:numel(configs)
    cfg = configs(ci);
    cfg.params = adaptiveParams; cfg.model = model;
    seedResults = [];
    for seed = mainSeeds
      tasks = makeTasks(scenario, 140, seed, 0.0, model);
      r = simulateOne(tasks, cfg, model);
      r.scenario = scenario; r.seed = seed;
      seedResults = [seedResults; r]; %#ok<AGROW>
    end
    agg = aggregateSeeds(seedResults, scenario, cfg.name);
    mainRows{end+1, 1} = agg; %#ok<AGROW>
  end
end

% ---------- Baseline calibration sweep on independent development seeds ----------
% Selection rule fixed before looking at robustness seeds: among configurations
% that pass the target-direction screen on development seeds, minimize small-
% mixed normalized total cost subject to high-demand cost increase <= 5% and
% summary-count increase <= 10% in the small-mixed scenario.
calRows = {};
devSeeds = [271828 314159];
for gi = 1:numel(candidateGrid)
  p = candidateGrid(gi);
  small = evaluateConfigOnSeeds('small_mixed', devSeeds, p, model, configs, adaptiveParams);
  high = evaluateConfigOnSeeds('high_demand', devSeeds, p, model, configs, adaptiveParams);
  row = struct('candidate', gi, 'xLo', p.xLo, 'xHi', p.xHi, ...
    'warmup', p.warmupTasks, 'theta', p.theta, 'windowFloorRatio', p.windowFloorRatio, ...
    'deltaUpTenths', p.deltaUpTenths, 'maxAlphaDownTenths', p.maxAlphaDownTenths, ...
    'maxRhoDownTenths', p.maxRhoDownTenths, 'rhoStartU', NaN, 'rhoGainTenths', NaN, ...
    'smallCostRatio', small.adaptiveCost / small.officialCost, ...
    'smallActiveRatio', small.adaptiveActive / small.officialActive, ...
    'smallSummaryRatio', small.adaptiveSummaries / small.officialSummaries, ...
    'highCostRatio', high.adaptiveCost / high.officialCost, ...
    'highActiveRatio', high.adaptiveActive / high.officialActive, ...
    'highSummaryRatio', high.adaptiveSummaries / high.officialSummaries);
  if isfield(p, 'rhoStartU'), row.rhoStartU = p.rhoStartU; row.rhoGainTenths = p.rhoGainTenths; end
  row.smallTargetPass = row.smallCostRatio <= 0.92 && row.smallActiveRatio <= 0.90 && row.smallSummaryRatio <= 1.10;
  row.highCostPass = row.highCostRatio <= 1.05;
  row.highRetentionMean = high.adaptiveRetention;
  row.highInterruptedRatio = high.adaptiveInterrupted;
  row.highRetentionAndInterruptedPass = row.highRetentionMean >= 126812 && row.highRetentionMean <= 158515 && ...
    row.highInterruptedRatio <= high.officialInterrupted + 1e-12;
  calRows{end+1, 1} = row; %#ok<AGROW>
end
calTbl = struct2table([calRows{:}]);
writetable(calTbl, fullfile(outDir, 'calibration_grid.csv'));

% Use the default policy for the main experiment. The calibration table is a
% report of candidate stability; selecting a different policy requires a
% separate reviewed change to policy-spec v1.
fprintf('CALIBRATION_GRID_ROWS=%d\n', height(calTbl));
fprintf('CALIBRATION_SMALL_TARGET_PASS=%d\n', sum(calTbl.smallTargetPass));
fprintf('CALIBRATION_HIGH_COST_PASS=%d\n', sum(calTbl.highCostPass));
fprintf('CALIBRATION_BOTH_PASS=%d\n', sum(calTbl.smallTargetPass & calTbl.highCostPass));
disp(calTbl(1:min(12,height(calTbl)),:));

% ---------- Robustness: cost weights +/-20%, demand shock +/-25%, seed/order ----------
sensRows = {};
for si = 1:numel(scenarios)
  scenario = scenarios{si};
  for seed = mainSeeds
    tasks = makeTasks(scenario, 140, seed, 0.0, model);
    base = struct('carryWeight', 1.0, 'summaryWeight', 1.0, 'shock', 0.0, 'order', 'forward');
    variants = { ...
      'base', base, ...
      'carry_-20', setfieldLocal(base, 'carryWeight', 0.8), ...
      'carry_+20', setfieldLocal(base, 'carryWeight', 1.2), ...
      'summary_-20', setfieldLocal(base, 'summaryWeight', 0.8), ...
      'summary_+20', setfieldLocal(base, 'summaryWeight', 1.2), ...
      'demand_-25', setfieldLocal(base, 'shock', -0.25), ...
      'demand_+25', setfieldLocal(base, 'shock', 0.25), ...
      'reverse_order', setfieldLocal(base, 'order', 'reverse')};
    for vi = 1:2:numel(variants)
      label = variants{vi}; v = variants{vi + 1};
      shifted = applyVariant(tasks, v.shock, v.order);
      m = model; m.carryWeight = v.carryWeight; m.summaryWeight = v.summaryWeight;
      offCfg = configs(1); offCfg.params = adaptiveParams; offCfg.model = m;
      adCfg = configs(4); adCfg.params = adaptiveParams; adCfg.model = m;
      ro = simulateOne(shifted, offCfg, m);
      ra = simulateOne(shifted, adCfg, m);
      sensRows{end+1, 1} = struct('scenario', scenario, 'seed', seed, 'variant', label, ...
        'costRatio', ra.totalCost / ro.totalCost, ...
        'activeRatio', ra.avgActiveTokens / ro.avgActiveTokens, ...
        'summaryCountRatio', ra.summaries / ro.summaries, ...
        'interruptedRatioAdaptive', ra.interruptedTaskRatio, ...
        'interruptedRatioOfficial', ro.interruptedTaskRatio); %#ok<AGROW>
    end
  end
end
sensTbl = struct2table([sensRows{:}]);
writetable(sensTbl, fullfile(outDir, 'sensitivity.csv'));

% ---------- Main report table and checks ----------
mainTbl = struct2table([mainRows{:}]);
writetable(mainTbl, fullfile(outDir, 'main_results.csv'));
fprintf('\n===== MAIN RESULTS =====\n');
disp(mainTbl);

smallOfficial = findRow(mainTbl, 'small_mixed', 'official');
smallAdaptive = findRow(mainTbl, 'small_mixed', 'adaptive');
highOfficial = findRow(mainTbl, 'high_demand', 'official');
highAdaptive = findRow(mainTbl, 'high_demand', 'adaptive');

checks = struct();
checks.smallCostReduction = 1 - smallAdaptive.meanCost / smallOfficial.meanCost;
checks.smallActiveReduction = 1 - smallAdaptive.meanAvgActive / smallOfficial.meanAvgActive;
checks.smallSummaryIncrease = smallAdaptive.meanSummaries / smallOfficial.meanSummaries - 1;
checks.highCostIncrease = highAdaptive.meanCost / highOfficial.meanCost - 1;
checks.highThresholdRatioAdaptive = highAdaptive.meanHighModeThresholdRatio;
checks.highThresholdRatioOfficial = highOfficial.meanEffectiveThresholdRatio;
checks.highRetentionTokensAdaptive = highAdaptive.meanHighModeRetention;
checks.highRetentionTokensOfficial = highOfficial.meanRetentionBudget;
checks.highInterruptedAdaptive = highAdaptive.meanInterruptedTaskRatio;
checks.highInterruptedOfficial = highOfficial.meanInterruptedTaskRatio;
checks.highInterruptedNonWorse = highAdaptive.meanInterruptedTaskRatio <= highOfficial.meanInterruptedTaskRatio + 1e-12;
checks.smallCostPass = checks.smallCostReduction >= 0.08;
checks.smallActivePass = checks.smallActiveReduction >= 0.10;
checks.smallSummaryPass = checks.smallSummaryIncrease <= 0.10 + 1e-12;
checks.highCostPass = checks.highCostIncrease <= 0.05 + 1e-12;
checks.highThresholdPass = highAdaptive.meanHighModeThresholdRatio >= highOfficial.meanEffectiveThresholdRatio - 1e-12;
checks.highRetentionPass = highAdaptive.meanHighModeRetention >= highOfficial.meanRetentionBudget && ...
  highAdaptive.meanHighModeRetention <= floor((W - O) * 0.20);

fprintf('\n===== TARGET CHECKS (default policy-spec v1) =====\n');
disp(checks);

% Sensitivity direction audit: positive target 1 requires costRatio<1 and
% activeRatio<1; summary count increase <=10%; high-demand costRatio<=1.05.
sensAudit = struct();
for si = 1:numel(scenarios)
  mask = strcmp(sensTbl.scenario, scenarios{si});
  sensAudit.(scenarios{si}) = struct( ...
    'maxCostRatio', max(sensTbl.costRatio(mask)), ...
    'minCostRatio', min(sensTbl.costRatio(mask)), ...
    'maxActiveRatio', max(sensTbl.activeRatio(mask)), ...
    'minActiveRatio', min(sensTbl.activeRatio(mask)), ...
    'maxSummaryRatio', max(sensTbl.summaryCountRatio(mask)), ...
    'allSmallDirectionsHold', all(sensTbl.costRatio(mask) < 1 & sensTbl.activeRatio(mask) < 1 & ...
      sensTbl.summaryCountRatio(mask) <= 1.10 + 1e-12), ...
    'allHighCostWithin5pct', all(sensTbl.costRatio(mask) <= 1.05 + 1e-12));
end
fprintf('\n===== SENSITIVITY DIRECTION AUDIT =====\n');
disp(sensAudit);

% ---------- Change-request probe: validate promising decoupled-rho candidates ----------
% These are NOT applied to TypeScript or to the default adaptive config above.
% They test one reviewable proposal: keep alpha's monotone curve, shape rho's
% lower-response region independently with rhoStartU/rhoGainTenths.
proposalDefs = { ...
  struct('label', 'P1_x36_s70_g70', 'xHi', 0.36, 'rhoStartU', 0.70, 'rhoGainTenths', 70), ...
  struct('label', 'P2_x36_s78_g70', 'xHi', 0.36, 'rhoStartU', 0.78, 'rhoGainTenths', 70), ...
  struct('label', 'P3_x36_s78_g80', 'xHi', 0.36, 'rhoStartU', 0.78, 'rhoGainTenths', 80), ...
  struct('label', 'P4_x36_s70_g80', 'xHi', 0.36, 'rhoStartU', 0.70, 'rhoGainTenths', 80), ...
  struct('label', 'P5_x34_s78_g80', 'xHi', 0.34, 'rhoStartU', 0.78, 'rhoGainTenths', 80), ...
  struct('label', 'P6_x34_s78_g70', 'xHi', 0.34, 'rhoStartU', 0.78, 'rhoGainTenths', 70), ...
  struct('label', 'P7_x35_s78_g70', 'xHi', 0.35, 'rhoStartU', 0.78, 'rhoGainTenths', 70), ...
  struct('label', 'P8_x35_s78_g75', 'xHi', 0.35, 'rhoStartU', 0.78, 'rhoGainTenths', 75), ...
  struct('label', 'P9_x35_s76_g80', 'xHi', 0.35, 'rhoStartU', 0.76, 'rhoGainTenths', 80), ...
  struct('label', 'P10_x345_s78_g75', 'xHi', 0.345, 'rhoStartU', 0.78, 'rhoGainTenths', 75)};
proposalRows = {}; proposalSensRows = {};
for pi = 1:numel(proposalDefs)
  def = proposalDefs{pi};
  pProp = adaptiveParams;
  pProp.xHi = def.xHi; pProp.rhoStartU = def.rhoStartU; pProp.rhoGainTenths = def.rhoGainTenths;
  adCfg = configs(4); adCfg.params = pProp; adCfg.model = model;
  offCfg = configs(1); offCfg.params = adaptiveParams; offCfg.model = model;
  for si = 1:numel(scenarios)
    scenario = scenarios{si};
    offRows = []; adRows = [];
    for seed = mainSeeds
      tasks = makeTasks(scenario, 140, seed, 0.0, model);
      ro = simulateOne(tasks, offCfg, model); ra = simulateOne(tasks, adCfg, model);
      offRows = [offRows; ro]; adRows = [adRows; ra]; %#ok<AGROW>
    end
    proposalRows{end+1,1} = struct('label', def.label, 'scenario', scenario, ...
      'xHi', def.xHi, 'rhoStartU', def.rhoStartU, 'rhoGainTenths', def.rhoGainTenths, ...
      'costRatio', mean([adRows.totalCost]) / mean([offRows.totalCost]), ...
      'activeRatio', mean([adRows.avgActiveTokens]) / mean([offRows.avgActiveTokens]), ...
      'summaryRatio', mean([adRows.summaries]) / mean([offRows.summaries]), ...
      'highThreshold', mean([adRows.meanHighModeThresholdRatio]), ...
      'highRetention', mean([adRows.meanHighModeRetention]), ...
      'interruptedAdaptive', mean([adRows.interruptedTaskRatio]), ...
      'interruptedOfficial', mean([offRows.interruptedTaskRatio]), ...
      'minCostRatioSeed', min([adRows.totalCost] ./ [offRows.totalCost]), ...
      'maxCostRatioSeed', max([adRows.totalCost] ./ [offRows.totalCost])); %#ok<AGROW>
    % Robustness perturbation for this candidate.
    base = struct('carryWeight', 1.0, 'summaryWeight', 1.0, 'shock', 0.0, 'order', 'forward');
    variants = {'base', base, 'carry_-20', setfieldLocal(base,'carryWeight',0.8), ...
      'carry_+20', setfieldLocal(base,'carryWeight',1.2), ...
      'summary_-20', setfieldLocal(base,'summaryWeight',0.8), ...
      'summary_+20', setfieldLocal(base,'summaryWeight',1.2), ...
      'demand_-25', setfieldLocal(base,'shock',-0.25), ...
      'demand_+25', setfieldLocal(base,'shock',0.25), ...
      'reverse_order', setfieldLocal(base,'order','reverse')};
    for vi = 1:2:numel(variants)
      label = variants{vi}; v = variants{vi+1};
      shifted = applyVariant(makeTasks(scenario, 140, mainSeeds(1), 0.0, model), v.shock, v.order);
      m = model; m.carryWeight = v.carryWeight; m.summaryWeight = v.summaryWeight;
      oCfg = configs(1); oCfg.params = adaptiveParams; oCfg.model = m;
      aCfg = configs(4); aCfg.params = pProp; aCfg.model = m;
      ro = simulateOne(shifted, oCfg, m); ra = simulateOne(shifted, aCfg, m);
      proposalSensRows{end+1,1} = struct('label', def.label, 'scenario', scenario, ...
        'variant', label, 'costRatio', ra.totalCost / ro.totalCost, ...
        'activeRatio', ra.avgActiveTokens / ro.avgActiveTokens, ...
        'summaryRatio', ra.summaries / ro.summaries, ...
        'interruptedAdaptive', ra.interruptedTaskRatio, ...
        'interruptedOfficial', ro.interruptedTaskRatio); %#ok<AGROW>
    end
  end
end
proposalTbl = struct2table([proposalRows{:}]);
writetable(proposalTbl, fullfile(outDir, 'proposal_results.csv'));
proposalSensTbl = struct2table([proposalSensRows{:}]);
writetable(proposalSensTbl, fullfile(outDir, 'proposal_sensitivity.csv'));
fprintf('\n===== CHANGE-REQUEST PROBE (NOT APPLIED) =====\n');
disp(proposalTbl);
proposalAudit = struct();
for pi = 1:numel(proposalDefs)
  label = proposalDefs{pi}.label;
  sm = proposalTbl(strcmp(proposalTbl.label,label) & strcmp(proposalTbl.scenario,'small_mixed'),:);
  hi = proposalTbl(strcmp(proposalTbl.label,label) & strcmp(proposalTbl.scenario,'high_demand'),:);
  ss = proposalSensTbl(strcmp(proposalSensTbl.label,label) & strcmp(proposalSensTbl.scenario,'small_mixed'),:);
  hs = proposalSensTbl(strcmp(proposalSensTbl.label,label) & strcmp(proposalSensTbl.scenario,'high_demand'),:);
  a = struct();
  a.mainSmallPass = sm.costRatio <= 0.92 && sm.activeRatio <= 0.90 && sm.summaryRatio <= 1.10 + 1e-12;
  a.mainHighPass = hi.highThreshold >= 0.693359375 - 1e-12 && hi.highRetention >= 126812 && ...
    hi.highRetention <= 158515 && hi.interruptedAdaptive <= hi.interruptedOfficial + 1e-12 && hi.costRatio <= 1.05;
  a.smallSensitivityAllDirections = all(ss.costRatio < 1 & ss.activeRatio < 1 & ss.summaryRatio <= 1.10 + 1e-12 & ...
    ss.costRatio <= 0.92 & ss.activeRatio <= 0.90);
  a.highSensitivityCostWithin5pct = all(hs.costRatio <= 1.05 + 1e-12);
  a.smallCostRatio = sm.costRatio; a.smallActiveRatio = sm.activeRatio; a.smallSummaryRatio = sm.summaryRatio;
  a.highCostRatio = hi.costRatio; a.highRetention = hi.highRetention; a.highInterrupted = hi.interruptedAdaptive;
  proposalAudit.(label) = a;
end
disp(proposalAudit);

% ---------- Exploratory confirmation of author-selected primary proposal P7 ----------
% The author records that these seeds were not used for parameter selection.
% The repository has no external timestamp proving preregistration; treat this
% block as author-claimed exploratory confirmation, not a registered trial.
confirmSeeds = [424243 525259 626263];
confirmDef = struct('label', 'P7_x35_s78_g70', 'xHi', 0.35, 'rhoStartU', 0.78, 'rhoGainTenths', 70);
confirmParams = adaptiveParams;
confirmParams.xHi = confirmDef.xHi; confirmParams.rhoStartU = confirmDef.rhoStartU;
confirmParams.rhoGainTenths = confirmDef.rhoGainTenths;
confirmRows = {}; confirmSensRows = {};
for si = 1:numel(scenarios)
  scenario = scenarios{si}; offRows = []; adRows = [];
  for seed = confirmSeeds
    tasks = makeTasks(scenario, 140, seed, 0.0, model);
    oCfg = configs(1); oCfg.params = adaptiveParams; oCfg.model = model;
    aCfg = configs(4); aCfg.params = confirmParams; aCfg.model = model;
    ro = simulateOne(tasks, oCfg, model); ra = simulateOne(tasks, aCfg, model);
    offRows = [offRows; ro]; adRows = [adRows; ra]; %#ok<AGROW>
  end
  confirmRows{end+1,1} = struct('label', confirmDef.label, 'scenario', scenario, 'seeds', num2str(confirmSeeds), ...
    'costRatio', mean([adRows.totalCost]) / mean([offRows.totalCost]), ...
    'activeRatio', mean([adRows.avgActiveTokens]) / mean([offRows.avgActiveTokens]), ...
    'summaryRatio', mean([adRows.summaries]) / mean([offRows.summaries]), ...
    'highThreshold', mean([adRows.meanHighModeThresholdRatio]), ...
    'highRetention', mean([adRows.meanHighModeRetention]), ...
    'interruptedAdaptive', mean([adRows.interruptedTaskRatio]), ...
    'interruptedOfficial', mean([offRows.interruptedTaskRatio]), ...
    'minSeedCostRatio', min([adRows.totalCost] ./ [offRows.totalCost]), ...
    'maxSeedCostRatio', max([adRows.totalCost] ./ [offRows.totalCost])); %#ok<AGROW>
  base = struct('carryWeight', 1.0, 'summaryWeight', 1.0, 'shock', 0.0, 'order', 'forward');
  variants = {'base', base, 'carry_-20', setfieldLocal(base,'carryWeight',0.8), ...
    'carry_+20', setfieldLocal(base,'carryWeight',1.2), ...
    'summary_-20', setfieldLocal(base,'summaryWeight',0.8), ...
    'summary_+20', setfieldLocal(base,'summaryWeight',1.2), ...
    'demand_-25', setfieldLocal(base,'shock',-0.25), ...
    'demand_+25', setfieldLocal(base,'shock',0.25), ...
    'reverse_order', setfieldLocal(base,'order','reverse')};
  for seed = confirmSeeds
    raw = makeTasks(scenario, 140, seed, 0.0, model);
    for vi = 1:2:numel(variants)
      label = variants{vi}; v = variants{vi+1};
      shifted = applyVariant(raw, v.shock, v.order);
      m = model; m.carryWeight = v.carryWeight; m.summaryWeight = v.summaryWeight;
      oCfg = configs(1); oCfg.params = adaptiveParams; oCfg.model = m;
      aCfg = configs(4); aCfg.params = confirmParams; aCfg.model = m;
      ro = simulateOne(shifted, oCfg, m); ra = simulateOne(shifted, aCfg, m);
      confirmSensRows{end+1,1} = struct('label', confirmDef.label, 'scenario', scenario, ...
        'seed', seed, 'variant', label, 'costRatio', ra.totalCost / ro.totalCost, ...
        'activeRatio', ra.avgActiveTokens / ro.avgActiveTokens, ...
        'summaryRatio', ra.summaries / ro.summaries, ...
        'interruptedAdaptive', ra.interruptedTaskRatio, ...
        'interruptedOfficial', ro.interruptedTaskRatio); %#ok<AGROW>
    end
  end
end
confirmTbl = struct2table([confirmRows{:}]);
writetable(confirmTbl, fullfile(outDir, 'confirm_results.csv'));
confirmSensTbl = struct2table([confirmSensRows{:}]);
writetable(confirmSensTbl, fullfile(outDir, 'confirm_sensitivity.csv'));
fprintf('\n===== EXPLORATORY CONFIRMATION (P7, AUTHOR-NAMED SEEDS, NO EXTERNAL TIMESTAMP) =====\n');
disp(confirmTbl);
cs = confirmTbl(strcmp(confirmTbl.scenario,'small_mixed'),:);
ch = confirmTbl(strcmp(confirmTbl.scenario,'high_demand'),:);
ss = confirmSensTbl(strcmp(confirmSensTbl.scenario,'small_mixed'),:);
hs = confirmSensTbl(strcmp(confirmSensTbl.scenario,'high_demand'),:);
confirmAudit = struct();
confirmAudit.smallCostPass = cs.costRatio <= 0.92;
confirmAudit.smallActivePass = cs.activeRatio <= 0.90;
confirmAudit.smallSummaryPass = cs.summaryRatio <= 1.10 + 1e-12;
confirmAudit.highThresholdPass = ch.highThreshold >= 0.693359375 - 1e-12;
confirmAudit.highRetentionPass = ch.highRetention >= 126812 && ch.highRetention <= 158515;
confirmAudit.highInterruptedNonWorse = ch.interruptedAdaptive <= ch.interruptedOfficial + 1e-12;
confirmAudit.highCostPass = ch.costRatio <= 1.05 + 1e-12;
confirmAudit.smallCostDirectionAllVariants = all(ss.costRatio < 1);
confirmAudit.smallActiveDirectionAllVariants = all(ss.activeRatio < 1);
confirmAudit.smallSummaryGuardAllVariants = all(ss.summaryRatio <= 1.10 + 1e-12);
confirmAudit.highCostAllVariantsWithin5pct = all(hs.costRatio <= 1.05 + 1e-12);
confirmAudit.highInterruptedAllVariantsNonWorse = all(hs.interruptedAdaptive <= hs.interruptedOfficial + 1e-12);
confirmAudit.smallSummaryWorstVariant = max(ss.summaryRatio);
confirmAudit.smallCostWorstVariant = max(ss.costRatio);
confirmAudit.smallActiveWorstVariant = max(ss.activeRatio);
confirmAudit.highCostWorstVariant = max(hs.costRatio);
disp(confirmAudit);

% ---------- Figures ----------
plotCostAndContext(mainTbl, scenarios, outDir);
plotSensitivity(sensTbl, outDir);
plotCalibration(calTbl, outDir);
plotPolicyTrajectory();

% ---------- Persist machine-readable evidence ----------
report = struct();
report.schema = 'adaptive-compaction-sim-v1';
report.matlabVersion = version;
report.model = model;
report.defaultParams = adaptiveParams;
report.mainSeeds = mainSeeds;
report.developmentSeeds = devSeeds;
report.main = [mainRows{:}];
report.checks = checks;
report.sensitivityAudit = sensAudit;
report.proposalResults = [proposalRows{:}];
report.proposalAudit = proposalAudit;
report.confirmatory = [confirmRows{:}];
report.confirmatoryAudit = confirmAudit;
report.calibrationRows = height(calTbl);
report.limitations = {'synthetic scalar token model; no LLM quality claim', ...
  'summary costs are token-equivalent model units, not provider invoices', ...
  'MATLAB randn/rand streams are implementation-defined; same release and seeds reproduce results'};
fid = fopen(fullfile(outDir, 'results.json'), 'w');
fwrite(fid, jsonencode(report, 'PrettyPrint', true), 'char');
fclose(fid);
fprintf('\nWROTE %s\n', outDir);

% ===================== Local functions =====================
function grid = buildCandidateGrid()
  i = 0;
  grid = struct('xLo', {}, 'xHi', {}, 'warmupTasks', {}, 'theta', {}, 'windowFloorRatio', {}, ...
    'deltaUpTenths', {}, 'maxAlphaDownTenths', {}, 'maxRhoDownTenths', {}, 'rhoStartU', {}, 'rhoGainTenths', {});
  % Round 3 (EXPERIMENT ONLY, not policy-spec v1): retain the existing alpha
  % curve but let rho stay near its lower band until u passes rhoStartU, then
  % rise smoothly to the configured upper asymptote. This is a change-request
  % probe, never written into the TypeScript defaults by this script.
  for xHi = [0.34 0.36 0.38 0.40 0.42 0.44 0.46 0.48]
    for rhoStartU = [0.60 0.70 0.78]
      for rhoGainTenths = [60 70 80 90]
        i = i + 1;
        grid(i).xLo = 0.05; grid(i).xHi = xHi; grid(i).warmupTasks = 4;
        grid(i).theta = 0.50; grid(i).windowFloorRatio = 0.03;
        grid(i).deltaUpTenths = 5; grid(i).maxAlphaDownTenths = 20; grid(i).maxRhoDownTenths = 10;
        grid(i).rhoStartU = rhoStartU; grid(i).rhoGainTenths = rhoGainTenths;
      end
    end
  end
end

function out = evaluateConfigOnSeeds(scenario, seeds, params, model, configs, defaultParams)
  offVals = []; adVals = [];
  adCfg = configs(4); adCfg.params = mergeParams(defaultParams, params); adCfg.model = model;
  for seed = seeds
    tasks = makeTasks(scenario, 140, seed, 0.0, model);
    offCfg = configs(1); offCfg.params = defaultParams; offCfg.model = model;
    ro = simulateOne(tasks, offCfg, model); ra = simulateOne(tasks, adCfg, model);
    offVals = [offVals; ro.totalCost ro.avgActiveTokens ro.summaries ro.interruptedTaskRatio]; %#ok<AGROW>
    adVals(end+1,:) = [ra.totalCost ra.avgActiveTokens ra.summaries ra.meanHighModeRetention ra.interruptedTaskRatio]; %#ok<AGROW>
  end
  out = struct('officialCost', mean(offVals(:,1)), 'officialActive', mean(offVals(:,2)), ...
    'officialSummaries', mean(offVals(:,3)), ...
    'officialInterrupted', mean(offVals(:,4)), ...
    'adaptiveCost', mean(adVals(:,1)), 'adaptiveActive', mean(adVals(:,2)), ...
    'adaptiveSummaries', mean(adVals(:,3)), 'adaptiveRetention', mean(adVals(:,4)), ...
    'adaptiveInterrupted', mean(adVals(:,5)));
end

function merged = mergeParams(defaults, overrides)
  merged = defaults;
  names = fieldnames(overrides);
  for i = 1:numel(names), merged.(names{i}) = overrides.(names{i}); end
end

function s = setfieldLocal(s, name, value)
  s.(name) = value;
end

function shifted = applyVariant(tasks, shock, order)
  shifted = tasks;
  if strcmp(order, 'reverse'), shifted = shifted(end:-1:1); end
  if shock ~= 0
    for i = 1:numel(shifted)
      shifted(i).D = max(1000, round(shifted(i).D * (1 + shock)));
    end
  end
end

function tasks = makeTasks(scenario, n, seed, extraVolatility, model)
  stream = RandStream('mt19937ar', 'Seed', seed);
  tasks = struct('id', {}, 'D', {}, 'weights', {});
  for i = 1:n
    switch scenario
      case 'small_mixed'
        u = rand(stream);
        if u < 0.78
          % Mostly low-cost chatter below the absolute/relative eligibility floor.
          D = 2200 + rand(stream) * 23000;
        elseif u < 0.96
          % Eligible moderately sized tasks dominate the arithmetic mean.
          D = 175000 + rand(stream) * 85000;
        else
          % Occasional heavy tool/log tasks.
          D = 300000 + rand(stream) * 170000;
        end
      case 'high_demand'
        D = exp(log(520000) + 0.42 * randn(stream));
        D = min(1300000, max(270000, D));
      otherwise
        error('unknown scenario');
    end
    if extraVolatility ~= 0
      D = D * (1 + extraVolatility * (2 * rand(stream) - 1));
    end
    D = max(1000, round(D));
    nr = max(2, ceil(D / model.chunkTarget));
    w = -log(max(rand(stream, nr, 1), 1e-15));
    w = w / sum(w);
    tasks(i).id = i; tasks(i).D = D; tasks(i).weights = w;
  end
end

function r = simulateOne(tasks, cfg, model)
  W = model.W; O = model.O; H = model.H;
  rhoHighFloor = 190;
  if cfg.adaptive
    st = initState();
    if isfield(cfg.params, 'rhoGainTenths')
      rhoHighFloor = 100 + 0.9 * cfg.params.rhoGainTenths;
    end
    % Initial decision at the cold prior is needed only for reporting.
  end
  nodes = [];
  totalCost = 0; carryCost = 0; summaryCost = 0;
  summaries = 0; calls = 0; pressureArea = 0;
  interruptedTasks = 0; truncatedNoRange = 0;
  effectiveThresholdSum = 0; retentionSum = 0; decisionPoints = 0;
  highT = 0; highR = 0; highPoints = 0;
  retentions = zeros(0,1); thresholds = zeros(0,1);
  for ti = 1:numel(tasks)
    g = 0; interrupted = false;
    chunks = tasks(ti).weights * tasks(ti).D;
    chunks(end) = tasks(ti).D - sum(chunks(1:end-1));
    for j = 1:numel(chunks)
      P = model.baselineTokens + sum(nodes);
      if cfg.adaptive
        [dec, st] = policyEvaluate(st, g, W, O, model, cfg.params);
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
      % High tier = nominal alpha has reached the real capacity cap, so the
      % effective threshold equals W-O-H (not merely the rounded 69.3% label).
      if cfg.adaptive && T == W - O - H && st.rhoTenths >= rhoHighFloor
        highT = highT + T / W; highR = highR + R; highPoints = highPoints + 1;
      end
      retentions(end+1,1) = R; thresholds(end+1,1) = T / W; %#ok<AGROW>
      while P >= T
        % Select oldest nodes while keeping the newest suffix up to budget R.
        if isempty(nodes), break; end
        % Actual tail is nodes(tailStart:end), where tail is accumulated.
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
        qRaw = min(model.maxSummaryTokens, ceil(model.summaryBaseTokens + model.summaryGamma * oldSum));
        qFramed = qRaw + model.framingTokens;
        if qFramed >= oldSum
          truncatedNoRange = truncatedNoRange + 1; break;
        end
        % Summary call reuses the warm conversation prefix and emits qRaw.
        sInput = P + model.summaryInstructionTokens;
        summaryCarry = effectiveCarry(sInput, model);
        summaryCost = summaryCost + model.summaryWeight * (sInput * summaryCarry + qRaw);
        totalCost = totalCost + model.summaryWeight * (sInput * summaryCarry + qRaw);
        nodes = [qFramed, nodes(oldCount+1:end)]; %#ok<AGROW>
        summaries = summaries + 1; interrupted = true;
        P = model.baselineTokens + sum(nodes);
      end
      % Next model call carries current active context.
      callCarry = model.carryWeight * effectiveCarry(P, model);
      cost = P * callCarry;
      carryCost = carryCost + cost; totalCost = totalCost + cost;
      calls = calls + 1; pressureArea = pressureArea + P;
      nodes(end+1) = chunks(j); %#ok<AGROW>
      g = g + chunks(j);
    end
    if interrupted, interruptedTasks = interruptedTasks + 1; end
    if cfg.adaptive
      st = policySettle(st, g, W, O, model, cfg.params);
    end
  end
  if highPoints > 0, highMeanT = highT / highPoints; highMeanR = highR / highPoints;
  else, highMeanT = NaN; highMeanR = NaN; end
  r = struct('totalCost', totalCost, 'carryCost', carryCost, 'summaryCost', summaryCost, ...
    'summaries', summaries, 'calls', calls, 'avgActiveTokens', pressureArea / calls, ...
    'meanEffectiveThresholdRatio', effectiveThresholdSum / decisionPoints, ...
    'meanRetentionBudget', retentionSum / decisionPoints, ...
    'meanHighModeThresholdRatio', highMeanT, 'meanHighModeRetention', highMeanR, ...
    'highModeDecisionPoints', highPoints, ...
    'interruptedTasks', interruptedTasks, 'interruptedTaskRatio', interruptedTasks / numel(tasks), ...
    'tasks', numel(tasks), 'requests', calls, 'unresolvedNoRange', truncatedNoRange);
end

function f = effectiveCarry(P, model)
  share = min(model.cacheShareCap, model.cacheBaseShare + model.cachePressureGain * P / model.W);
  f = (1 - share) + share * model.cacheReadPrice;
end

function agg = aggregateSeeds(rows, scenario, name)
  agg = struct('scenario', scenario, 'strategy', name, ...
    'meanCost', mean([rows.totalCost]), 'meanCarryCost', mean([rows.carryCost]), ...
    'meanSummaryCost', mean([rows.summaryCost]), 'meanSummaries', mean([rows.summaries]), ...
    'meanCalls', mean([rows.calls]), 'meanAvgActive', mean([rows.avgActiveTokens]), ...
    'meanEffectiveThresholdRatio', mean([rows.meanEffectiveThresholdRatio]), ...
    'meanRetentionBudget', mean([rows.meanRetentionBudget]), ...
    'meanHighModeThresholdRatio', mean([rows.meanHighModeThresholdRatio]), ...
    'meanHighModeRetention', mean([rows.meanHighModeRetention]), ...
    'meanHighModeDecisionPoints', mean([rows.highModeDecisionPoints]), ...
    'meanInterruptedTaskRatio', mean([rows.interruptedTaskRatio]), ...
    'minCost', min([rows.totalCost]), 'maxCost', max([rows.totalCost]), ...
    'seedCount', numel(rows), 'unresolvedNoRange', sum([rows.unresolvedNoRange]));
end

function row = findRow(tbl, scenario, strategy)
  mask = strcmp(tbl.scenario, scenario) & strcmp(tbl.strategy, strategy);
  if sum(mask) ~= 1, error('row not unique: %s/%s', scenario, strategy); end
  row = tbl(mask, :);
end

% ---------- Policy mirror (kept numerically identical to TypeScript core) ----------
function st = initState()
  st = struct('alphaTenths', 550, 'rhoTenths', 150, 'basis', '', 'temp', false, ...
    'validCount', 0, 'eligibleCount', 0, 'eligibleSum', 0, 'sortedD', zeros(1,0));
end

function [alpha, rho] = quantizedTarget(D, W, p)
  x = D / W;
  s = min(1, max(0, (x - p.xLo) / (p.xHi - p.xLo)));
  u = s * s * (3 - 2 * s);
  alpha = 400 + round(300 * u);
  if isfield(p, 'rhoStartU')
    % Change-request probe: asymmetric retention curve, monotone in demand.
    z = min(1, max(0, (u - p.rhoStartU) / (1 - p.rhoStartU)));
    rho = 100 + round(p.rhoGainTenths * (z * z * (3 - 2 * z)));
  else
    rho = 100 + round(100 * u);
  end
end

function [histA, histR, priorDemand, coldStart] = historyTarget(st, W, p)
  priorDemand = ((p.xLo + p.xHi) / 2) * W;
  if st.eligibleCount > 0
    [histA, histR] = quantizedTarget(st.eligibleSum / st.eligibleCount, W, p);
    coldStart = false;
  elseif st.validCount < p.warmupTasks
    histA = 550; histR = 150; coldStart = true;
  else
    histA = 400; histR = 100; coldStart = false;
  end
end

function [dec, st] = policyEvaluate(st, g, W, O, model, p)
  basis = sprintf('route|%d|%d|%d', W, O, model.H);
  [histA, histR, priorDemand, coldStart] = historyTarget(st, W, p);
  if ~strcmp(st.basis, basis)
    st.alphaTenths = histA; st.rhoTenths = histR; st.temp = false;
  end
  candA = histA; candR = histR;
  if st.eligibleCount > 0
    meanD = st.eligibleSum / st.eligibleCount;
    if g > meanD, [candA, candR] = quantizedTarget(g, W, p); end
  elseif coldStart
    if g > priorDemand, [candA, candR] = quantizedTarget(g, W, p); end
  elseif g > 0
    [candA, candR] = quantizedTarget(g, W, p);
  end
  if candA >= st.alphaTenths + p.deltaUpTenths
    st.alphaTenths = candA; st.temp = true;
  end
  if candR >= st.rhoTenths + p.deltaUpTenths
    st.rhoTenths = candR; st.temp = true;
  end
  st.basis = basis;
  T = min(floor(W * st.alphaTenths / 1000), W - O - model.H);
  R = floor((W - O) * st.rhoTenths / 1000);
  dec = struct('T', T, 'R', R, 'fallback', W - O - model.H < 0.40 * W || T <= R);
end

function st = policySettle(st, g, W, O, model, p)
  % Last pre-step already normalized the basis. Insert valid completed D.
  sorted = st.sortedD; pos = find(sorted <= g, 1, 'last');
  if isempty(pos), pos = 0; end
  st.sortedD = [sorted(1:pos), g, sorted(pos+1:end)];
  st.validCount = st.validCount + 1;
  n = numel(st.sortedD); mid = floor(n/2);
  if mod(n,2) == 1, med = st.sortedD(mid+1); else, med = (st.sortedD(mid) + st.sortedD(mid+1)) / 2; end
  gmin = max(p.gminAbs, p.windowFloorRatio * W);
  ell = max(gmin, p.theta * med);
  if g >= ell, st.eligibleCount = st.eligibleCount + 1; st.eligibleSum = st.eligibleSum + g; end
  if st.eligibleCount > 0
    [targetA, targetR] = quantizedTarget(st.eligibleSum / st.eligibleCount, W, p);
  elseif st.validCount < p.warmupTasks
    targetA = 550; targetR = 150;
  else
    targetA = 400; targetR = 100;
  end
  st.alphaTenths = adjustLevel(st.alphaTenths, targetA, p.maxAlphaDownTenths, p.deltaUpTenths);
  st.rhoTenths = adjustLevel(st.rhoTenths, targetR, p.maxRhoDownTenths, p.deltaUpTenths);
  st.temp = false;
  st.basis = sprintf('route|%d|%d|%d', W, O, model.H);
end

function v = adjustLevel(v, target, maxDown, deltaUp)
  if target >= v + deltaUp
    v = target;
  elseif target < v
    v = max(target, v - maxDown);
  end
end

% ---------- Figures ----------
function plotCostAndContext(tbl, scenarios, outDir)
  f = figure('Visible', 'off', 'Color', 'w', 'Position', [100 100 1180 470]);
  subplot(1,2,1);
  hold on; grid on;
  labels = {'official','40/10','70/20','adaptive'};
  strategies = {'official','fixed_40_10','fixed_70_20','adaptive'};
  colors = [0.25 0.25 0.25; 0.80 0.45 0.15; 0.55 0.30 0.65; 0.05 0.55 0.50];
  vals = zeros(2,4);
  for s = 1:2
    base = tbl.meanCost(strcmp(tbl.scenario, scenarios{s}) & strcmp(tbl.strategy,'official'));
    for k = 1:4, vals(s,k) = tbl.meanCost(strcmp(tbl.scenario, scenarios{s}) & strcmp(tbl.strategy,strategies{k})) / base; end
  end
  b = bar(vals, 'grouped'); for k=1:4, b(k).FaceColor = colors(k,:); end
  xticks(1:2); xticklabels({'small mixed', 'high demand'}); ylabel('normalized total cost vs official');
  title('Cost under identical synthetic demand'); legend(labels, 'Location','northoutside','Orientation','horizontal');
  subplot(1,2,2);
  vals2 = zeros(2,4);
  for s = 1:2
    base = tbl.meanAvgActive(strcmp(tbl.scenario, scenarios{s}) & strcmp(tbl.strategy,'official'));
    for k = 1:4, vals2(s,k) = tbl.meanAvgActive(strcmp(tbl.scenario, scenarios{s}) & strcmp(tbl.strategy,strategies{k})) / base; end
  end
  b = bar(vals2, 'grouped'); for k=1:4, b(k).FaceColor = colors(k,:); end
  xticks(1:2); xticklabels({'small mixed', 'high demand'}); ylabel('normalized average active tokens');
  title('Active context pressure before model calls'); ylim([0 1.3]);
  exportgraphics(f, fullfile(outDir, 'cost_and_context.png'), 'Resolution', 160);
  close(f);
end

function plotSensitivity(tbl, outDir)
  f = figure('Visible','off','Color','w','Position',[100 100 1180 470]);
  for s = 1:2
    subplot(1,2,s);
    scenario = {'small_mixed','high_demand'}; mask = strcmp(tbl.scenario, scenario{s});
    sub = tbl(mask,:);
    variants = unique(sub.variant, 'stable');
    means = zeros(numel(variants),1); spread = zeros(numel(variants),1);
    for k = 1:numel(variants)
      values = sub.costRatio(strcmp(sub.variant, variants{k}));
      means(k) = mean(values); spread(k) = max(values) - min(values);
    end
    x = 1:numel(variants); hold on; grid on;
    errorbar(x, means, spread/2, 'o', 'MarkerFaceColor', [0 0.447 0.741], 'Color', [0 0.447 0.741]);
    plot(xlim, [1 1], 'k--');
    set(gca,'XTick',x,'XTickLabel',strrep(variants,'_',' '),'XTickLabelRotation',35);
    ylabel('adaptive / official total cost'); title(strrep(scenario{s},'_',' '));
    xlim([0.5 numel(variants)+0.5]); ylim([0.86 1.06]);
  end
  exportgraphics(f, fullfile(outDir,'sensitivity_cost_ratios.png'),'Resolution',160); close(f);
end

function plotCalibration(tbl, outDir)
  f = figure('Visible','off','Color','w','Position',[100 100 1180 470]);
  subplot(1,2,1);
  scatter(tbl.smallActiveRatio, tbl.smallCostRatio, 46, tbl.rhoGainTenths, 'filled'); hold on; grid on;
  plot(xlim, [0.92 0.92], 'k--'); plot([0.90 0.90], ylim, 'k--');
  xlabel('small-mixed avg active / official'); ylabel('small-mixed total cost / official');
  title('Decoupled-rho probe: small-mixed'); cb = colorbar; cb.Label.String = 'rhoGainTenths'; axis tight;
  subplot(1,2,2);
  scatter(tbl.highSummaryRatio, tbl.highCostRatio, 46, tbl.rhoGainTenths, 'filled'); hold on; grid on;
  plot(xlim, [1.05 1.05], 'k--');
  xlabel('high-demand summaries / official'); ylabel('high-demand total cost / official');
  title('Decoupled-rho probe: high-demand'); cb = colorbar; cb.Label.String = 'rhoGainTenths'; axis tight;
  exportgraphics(f, fullfile(outDir,'calibration_grid.png'),'Resolution',160); close(f);
end

function plotPolicyTrajectory()
  outDir = fullfile(fileparts(mfilename('fullpath')), 'output');
  model = struct('W',1048576,'O',256000,'H',65536,'baselineTokens',28000,'chunkTarget',10000, ...
    'summaryBaseTokens',500,'summaryGamma',0.055,'framingTokens',320,'maxSummaryTokens',48000, ...
    'summaryInstructionTokens',420,'cacheReadPrice',0.28,'cacheBaseShare',0.30, ...
    'cachePressureGain',0.50,'cacheShareCap',0.85,'carryWeight',1,'summaryWeight',1);
  p = struct('xLo',0.05,'xHi',0.30,'warmupTasks',4,'theta',0.50,'gminAbs',8192, ...
    'windowFloorRatio',0.03,'deltaUpTenths',5,'maxAlphaDownTenths',20,'maxRhoDownTenths',10);
  tasks = makeTasks('small_mixed', 140, 104729, 0, model);
  st = initState(); W=model.W; O=model.O; nodes=[]; hist = zeros(numel(tasks),5);
  for ti=1:numel(tasks)
    g=0; chunks=tasks(ti).weights*tasks(ti).D; chunks(end)=tasks(ti).D-sum(chunks(1:end-1));
    for j=1:numel(chunks)
      P=model.baselineTokens+sum(nodes); [dec,st]=policyEvaluate(st,g,W,O,model,p); T=dec.T; R=dec.R;
      while P>=T
        tailSum=0; tailLen=0;
        for k=numel(nodes):-1:1
          if tailSum>=R, break; end
          tailSum=tailSum+nodes(k); tailLen=tailLen+1;
        end
        oldCount=numel(nodes)-tailLen; if oldCount<1, break; end
        oldSum=sum(nodes(1:oldCount)); q=min(model.maxSummaryTokens,ceil(model.summaryBaseTokens+model.summaryGamma*oldSum));
        if q+model.framingTokens>=oldSum, break; end
        nodes=[q+model.framingTokens,nodes(oldCount+1:end)]; P=model.baselineTokens+sum(nodes);
      end
      nodes(end+1)=chunks(j); g=g+chunks(j);
    end
    st=policySettle(st,g,W,O,model,p);
    hist(ti,:)=[ti st.alphaTenths/10 st.rhoTenths/10 tasks(ti).D/1000 st.eligibleCount];
  end
  f=figure('Visible','off','Color','w','Position',[100 100 1000 460]);
  yyaxis left; plot(hist(:,1),hist(:,2),'LineWidth',1.6); hold on; plot(hist(:,1),hist(:,3),'LineWidth',1.6);
  ylabel('percent'); ylim([8 74]);
  yyaxis right; bar(hist(:,1),hist(:,4),'FaceAlpha',0.16); ylabel('task D (thousand tokens)');
  xlabel('task index'); title('Small-mixed policy trajectory (seed 104729): alpha, rho, demand'); grid on;
  legend({'alpha %','rho %','D_i (k tok)'},'Location','best');
  exportgraphics(f,fullfile(outDir,'policy_trajectory.png'),'Resolution',160); close(f);
end
