% Stage C exploratory external-assumption sensitivity, X-family 3^4=81.
% Report-only robustness evidence; not a guardrail and not a confirmation run.
clear variables;
here = fileparts(mfilename('fullpath')); addpath(fullfile(here, 'lib'));
outDir = fullfile(here, 'results'); if ~exist(outDir, 'dir'), mkdir(outDir); end
seeds = [733452679, 581152331, 1544655489, 3329710623];
scenarios = {'small_mixed','high_demand'};
cands = sc_build_candidates();
ci = find(cellfun(@(x) strcmp(x.id,'F3-057'),cands),1);
pC = cands{ci}.p; pV1 = sc_params('v1');
configs = {struct('name','official','adaptive',false,'alphaTenths',800,'rhoTenths',160,'p',[]), ...
  struct('name','v1_adaptive','adaptive',true,'alphaTenths',0,'rhoTenths',0,'p',pV1), ...
  struct('name','F3_057_exploratory','adaptive',true,'alphaTenths',0,'rhoTenths',0,'p',pC)};
rows = {}; modelRows = {}; t0 = tic; n = 0;
for sScale = [0.75 1.0 1.25]
  for cPrice = [0.21 0.28 0.35]
    for hChunk = [5000 10000 20000]
      for dIdx = 1:3
        dv = {'concentrated','base','dispersed'};
        n = n + 1;
        x = struct('summaryScale',sScale,'cacheReadPrice',cPrice,'chunkTarget',hChunk, ...
          'demandVariant',dv{dIdx},'id',sprintf('X%03d',n));
        model = sc_model(x);
        modelRows{end+1,1} = struct('xId',x.id,'index',n,'summaryScale',sScale,'cacheReadPrice',cPrice, ...
          'chunkTarget',hChunk,'demandVariant',dv{dIdx}); %#ok<AGROW>
        for si = 1:numel(scenarios)
          for seed = seeds
            tasks = sc_make_tasks(scenarios{si},140,seed,model);
            for ci2 = 1:numel(configs)
              r = sc_simulate(tasks,configs{ci2},model);
              rows{end+1,1} = struct('xId',x.id,'index',n,'summaryScale',sScale,'cacheReadPrice',cPrice, ...
                'chunkTarget',hChunk,'demandVariant',dv{dIdx},'scenario',scenarios{si}, ...
                'strategy',configs{ci2}.name,'seed',seed,'totalCost',r.totalCost,'summaries',r.summaries, ...
                'avgActiveTokens',r.avgActiveTokens,'interruptedTasks',r.interruptedTasks, ...
                'tasks',r.tasks,'calls',r.calls,'meanEffectiveThresholdRatio',r.meanEffectiveThresholdRatio, ...
                'meanHighModeThresholdRatio',r.meanHighModeThresholdRatio,'meanHighModeRetention',r.meanHighModeRetention, ...
                'highModeDecisionPoints',r.highModeDecisionPoints); %#ok<AGROW>
            end
          end
        end
        if mod(n,9)==0, fprintf('XFAMILY progress %d/81 elapsed=%.1fs\n',n,toc(t0)); end
      end
    end
  end
end
writetable(struct2table([modelRows{:}]),fullfile(outDir,'c_xfamily_models.csv'));
writetable(struct2table([rows{:}]),fullfile(outDir,'c_xfamily_runs.csv'));
meta = struct('stage','C-Xfamily-report-only','variants',n,'seeds',seeds,'strategies',{{'official','v1_adaptive','F3_057_exploratory'}},'elapsedSec',toc(t0));
fid=fopen(fullfile(outDir,'c_xfamily_meta.json'),'w'); fwrite(fid,jsonencode(meta,'PrettyPrint',true),'char'); fclose(fid);
fprintf('XFAMILY_DONE variants=%d runs=%d elapsed=%.3f\n',n,numel(rows),toc(t0));
