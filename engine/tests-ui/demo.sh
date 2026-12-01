set -e
D=$1; export HOME=$D XDG_CONFIG_HOME=$D/.c GIT_CONFIG_NOSYSTEM=1
git config --global user.name Demo; git config --global user.email demo@x.com; git config --global init.defaultBranch main
git init -q --bare $D/remote.git
mkdir -p $D/Projects; R=$D/Projects/api; git init -q $R; cd $R
git remote add origin https://github.com/github-1/api.git
git config url.$D/remote.git.insteadOf https://github.com/github-1/api.git
c(){ echo "$2" >> $1; git add -A; git commit -qm "$3"; }
c README.md hi "Initial commit"; c auth.go package "Add authentication"
git checkout -qb docs; c docs.md one "Add API docs"; git checkout -q main; c auth.go fix "Fix login redirect"
git merge -q --no-ff docs -m "Merge branch 'docs'"; git tag v1.0; git push -q -u origin main
git checkout -qb feature/tokens; c token.go t "Add token store"; git checkout -q main
git clone -q $D/remote.git $D/other; cd $D/other; c other.txt x "Remote change from a teammate"; git push -q
cd $R; c config.yml port "Configure server port"
echo "new line" >> auth.go; echo "SECRET=1" > notes.txt; echo more >> README.md
