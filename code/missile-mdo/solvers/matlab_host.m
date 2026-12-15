function matlab_host(queueDir, idleTimeoutS)
%MATLAB_HOST Resident MATLAB session for the MDO engine lifecycle manager.
%
%   Started by the Host as
%       matlab -batch "addpath('<solvers>'); matlab_host('<queue>', 180)"
%   and driven through a file queue in <queue>:
%
%       req_0001.json  {"seq":1,"kind":"exec","fn":"structure_beam","workDir":"..."}
%       res_0001.json  {"seq":1,"ok":true,"fn":"structure_beam","ms":1234,"jobs":1}
%       req_0002.json  {"seq":2,"kind":"exit"}
%
%   A file queue is used instead of a socket because a listening TCP port can raise
%   a Windows firewall prompt in the middle of an unattended campaign, and because
%   the MATLAB side then stays a few dozen lines long. The unit function is called
%   exactly as the one-shot path calls it — `feval(fn, workDir)` with the work
%   directory as the current directory — so a resident run and a one-shot run produce
%   the same result.json.
%
%   The session exits by itself after idleTimeoutS without a request, so a Host that
%   crashes cannot leave a MATLAB process (about a gigabyte of memory) behind.
%
%   See lib/engines/matlab_session.js for the client half.

  if nargin < 1 || isempty(queueDir)
    error('matlab_host:noQueue', 'matlab_host needs the queue directory as its first argument');
  end
  if nargin < 2 || isempty(idleTimeoutS)
    idleTimeoutS = 180;
  end

  queueDir = char(queueDir);
  if ~exist(queueDir, 'dir')
    mkdir(queueDir);
  end

  pid = feature('getpid');
  info = struct( ...
    'pid', pid, ...
    'version', version, ...
    'startedAt', datestr(now, 'yyyy-mm-dd HH:MM:SS'), ...
    'queueDir', queueDir, ...
    'idleTimeoutS', idleTimeoutS, ...
    'pwd', pwd);
  writeText(fullfile(queueDir, 'ready.json'), jsonencode(info));
  fprintf('matlab_host: ready pid %d (MATLAB %s) in %s\n', pid, version, queueDir);

  lastActivity = tic;
  lastBeat = tic;
  jobs = 0;

  while true
    names = dir(fullfile(queueDir, 'req_*.json'));
    if isempty(names)
      if toc(lastActivity) >= idleTimeoutS
        writeText(fullfile(queueDir, 'exit.json'), jsonencode(struct( ...
          'pid', pid, 'reason', 'idle', 'idleS', idleTimeoutS, 'jobs', jobs, ...
          'at', datestr(now, 'yyyy-mm-dd HH:MM:SS'))));
        fprintf('matlab_host: idle for %d s, exiting after %d job(s)\n', idleTimeoutS, jobs);
        return
      end
      pause(0.1);
      continue
    end

    names = sort({names.name});
    for k = 1:numel(names)
      reqPath = fullfile(queueDir, names{k});
      req = readJson(reqPath);
      if isempty(req)
        pause(0.1);
        req = readJson(reqPath);
      end
      if isempty(req)
        % the client writes atomically; an unparsable request is a leftover
        deleteFile(reqPath);
        continue
      end
      lastActivity = tic;

      if isfield(req, 'kind') && strcmp(req.kind, 'exit')
        seq = requestSeq(req);
        writeText(fullfile(queueDir, sprintf('res_%04d.json', seq)), jsonencode(struct( ...
          'seq', seq, 'kind', 'exit', 'ok', true, 'pid', pid, ...
          'at', datestr(now, 'yyyy-mm-dd HH:MM:SS'))));
        deleteFile(reqPath);
        fprintf('matlab_host: exit requested, %d job(s) served\n', jobs);
        return
      end

      seq = requestSeq(req);
      res = struct('seq', seq, 'kind', 'exec', 'ok', false, 'error', '', ...
        'fn', '', 'ms', 0, 'jobs', jobs, 'at', '');
      started = tic;
      try
        res.fn = char(req.fn);
        jobs = jobs + 1;
        runUnit(res.fn, char(req.workDir));
        res.ok = true;
      catch err
        res.ok = false;
        res.error = sprintf('%s: %s', err.identifier, err.message);
      end
      res.ms = round(1000 * toc(started));
      res.jobs = jobs;
      res.at = datestr(now, 'yyyy-mm-dd HH:MM:SS');
      writeText(fullfile(queueDir, sprintf('res_%04d.json', seq)), jsonencode(res));
      deleteFile(reqPath);

      if toc(lastBeat) > 5
        writeText(fullfile(queueDir, 'beat.json'), jsonencode(struct( ...
          'pid', pid, 'jobs', jobs, 'at', datestr(now, 'yyyy-mm-dd HH:MM:SS'))));
        lastBeat = tic;
      end
    end
  end
end

% -------------------------------------------------------------------------

function seq = requestSeq(req)
  if isfield(req, 'seq')
    seq = double(req.seq);
  else
    seq = 0;
  end
end

function runUnit(fn, workDir)
%RUNUNIT Evaluate one capability-unit driver on its work directory.
  if ~exist(workDir, 'dir')
    error('matlab_host:noWorkDir', 'the work directory does not exist: %s', workDir);
  end
  old = pwd;
  cleanup = onCleanup(@() cd(old)); %#ok<NASGU>
  cd(workDir);
  feval(fn, workDir);
end

function value = readJson(path)
  value = [];
  try
    if exist(path, 'file')
      value = jsondecode(fileread(path));
    end
  catch
    value = [];
  end
end

function writeText(path, text)
  tmp = [path '.tmp'];
  fid = fopen(tmp, 'w');
  if fid < 0
    error('matlab_host:write', 'cannot write %s', tmp);
  end
  fprintf(fid, '%s', text);
  fclose(fid);
  movefile(tmp, path, 'f');
end

function deleteFile(path)
  try
    if exist(path, 'file')
      delete(path);
    end
  catch
  end
end
