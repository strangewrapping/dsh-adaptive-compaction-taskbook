% Stage C / C0: author-side replication of frozen M0 + policy v1.
% Exploratory audit only; does not replace independent Stage B or D.
clear variables;
here = fileparts(mfilename('fullpath'));
addpath(fullfile(here, 'lib'));
outDir = fullfile(here, 'results'); if ~exist(outDir, 'dir'), mkdir(outDir); end
model = sc_model();
seeds = [104729, 130363, 155921];
scenarios = {'small_mixed', 'high_demand'};
members = {'official', 'fixed_40_10', 'fixed_70_20', 'adaptive_v1'};
rows = {};
tic;
for si = 1:numel(scenarios)
  scenario = scenarios{si};
  for mi = 1:numel(members)
    member = members{mi};
    rr = [];
    for seed = seeds
      tasks = sc_make_tasks(scenario, 140, seed, model);
      switch member
        case 'official', cfg = struct('name', member, 'adaptive', false, 'alphaTenths', 800, 'rhoTenths', 160, 'p', []);
        case 'fixed_40_10', cfg = struct('name', member, 'adaptive', false, 'alphaTenths', 400, 'rhoTenths', 100, 'p', []);
        case 'fixed_70_20', cfg = struct('name', member, 'adaptive', false, 'alphaTenths', 700, 'rhoTenths', 200, 'p', []);
        otherwise, cfg = struct('name', member, 'adaptive', true, 'alphaTenths', 0, 'rhoTenths', 0, 'p', sc_params('v1'));
      end
      r = sc_simulate(tasks, cfg, model);
      rr = [rr; r]; %#ok<AGROW>
    end
    rows{end+1, 1} = struct('scenario', scenario, 'strategy', member, ...
      'meanCost', mean([rr.totalCost]), 'meanCarryCost', mean([rr.carryCost]), ...
      'meanSummaryCost', mean([rr.summaryCost]), 'meanSummaries', mean([rr.summaries]), ...
      'meanCalls', mean([rr.calls]), 'meanAvgActive', mean([rr.avgActiveTokens]), ...
      'meanEffectiveThresholdRatio', mean([rr.meanEffectiveThresholdRatio]), ...
      'meanRetentionBudget', mean([rr.meanRetentionBudget]), ...
      'meanActualHighThresholdRatio', mean([rr.meanHighModeThresholdRatio]), ...
      'meanActualHighRetention', mean([rr.meanHighModeRetention]), ...
      'meanActualHighDecisionPoints', mean([rr.highModeDecisionPoints]), ...
      'meanInterruptedTaskRatio', mean([rr.interruptedTaskRatio])); %#ok<AGROW>
  end
end
elapsedSec = toc;
replicated = [rows{:}];
archive = readtable(fullfile(here, '..', '..', 'simulation', 'output', 'main_results.csv'));
mapOld = {'fixed_40_10', 'fixed_40_10'; 'fixed_70_20', 'fixed_70_20'; ...
  'adaptive_v1', 'adaptive'; 'official', 'official'};
diffs = {};
for i = 1:numel(replicated)
  a = replicated(i);
  oldName = mapOld{strcmp(mapOld(:,1), a.strategy), 2};
  old = archive(strcmp(archive.scenario, a.scenario) & strcmp(archive.strategy, oldName), :);
  fields = {'meanCost','oldMeanCost','meanSummaries','oldMeanSummaries','meanAvgActive','oldMeanAvgActive', ...
    'meanInterruptedTaskRatio','oldInterrupted'};
  d = struct('scenario', a.scenario, 'strategy', a.strategy, 'meanCost', a.meanCost, ...
    'oldMeanCost', old.meanCost, 'relCost', abs(a.meanCost - old.meanCost) / abs(old.meanCost), ...
    'meanSummaries', a.meanSummaries, 'oldMeanSummaries', old.meanSummaries, ...
    'meanAvgActive', a.meanAvgActive, 'oldMeanAvgActive', old.meanAvgActive, ...
    'meanInterruptedTaskRatio', a.meanInterruptedTaskRatio, 'oldInterrupted', old.meanInterruptedTaskRatio);
  diffs{end+1,1} = d; %#ok<AGROW>
  fprintf('%s/%s relCost=%.3g sum=%g/%g active=%.9g/%.9g interrupt=%.12g/%.12g\n', ...
    d.scenario, d.strategy, d.relCost, d.meanSummaries, d.oldMeanSummaries, ...
    d.meanAvgActive, d.oldMeanAvgActive, d.meanInterruptedTaskRatio, d.oldInterrupted);
end
report = struct('stage','C0-author-replication','matlabVersion',version,'elapsedSec',elapsedSec, ...
  'seeds',seeds,'rows',replicated,'comparisons',[diffs{:}], ...
  'note','Author-side replication only; not independent Stage B/D, not a new candidate or confirmation.');
fid = fopen(fullfile(outDir, 'baseline_replication.json'), 'w');
fwrite(fid, jsonencode(report, 'PrettyPrint', true), 'char'); fclose(fid);
fprintf('BASELINE_REPLICATION_DONE elapsedSec=%.3f\n', elapsedSec);
