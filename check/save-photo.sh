#!/bin/bash
set -eu
id=$1
out=$2
# The runner has Xcode and CocoaPods. Generate a disposable UI test target.
mkdir -p "$out/native"
cp check/SavePhoto.swift "$out/native/"
(
cd "$out/native"
if ! ruby -rxcodeproj -e "exit" 2>/dev/null; then export GEM_PATH="$(brew --prefix cocoapods)/libexec:$(gem env gempath)"; fi
ruby -rxcodeproj -e '
p = Xcodeproj::Project.new("Photo.xcodeproj")
t = p.new_target(:ui_test_bundle, "PhotoUI", :ios, "16.0")
t.add_file_references([p.main_group.new_file("SavePhoto.swift")])
t.build_configurations.each do |c|
  c.build_settings.merge!({"PRODUCT_BUNDLE_IDENTIFIER"=>"test.ysm.PhotoUI", "GENERATE_INFOPLIST_FILE"=>"YES", "SWIFT_VERSION"=>"5.0", "TARGETED_DEVICE_FAMILY"=>"1,2"})
end
p.save
s = Xcodeproj::XCScheme.new
s.add_build_target(t)
s.add_test_target(t)
s.save_as(p.path, "PhotoUI", true)
'
xcodebuild test -project Photo.xcodeproj -scheme PhotoUI -destination "platform=iOS Simulator,id=$id" -derivedDataPath "$RUNNER_TEMP/PhotoUI" -parallel-testing-enabled NO -maximum-test-execution-time-allowance 90
) > "$out/native.log" 2>&1 || { tail -40 "$out/native.log"; exit 1; }
