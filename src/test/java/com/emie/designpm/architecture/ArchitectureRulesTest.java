package com.emie.designpm.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;
import static org.junit.jupiter.api.Assertions.assertEquals;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchRule;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.TreeSet;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/**
 * 架构护栏：把包结构重构（package-by-feature）的成果、以及分层约束焊进 CI。
 *
 * 有历史欠债的规则不会一刀切失败——用"冻结清单"记录当前已知违规，规则只保证
 * <b>不再新增</b>。清单里的类修好后请从清单删除；想加新条目 = 先过 review 讨论。
 */
class ArchitectureRulesTest {

    private static final String ROOT = "com.emie.designpm";
    private static JavaClasses production;

    @BeforeAll
    static void importProductionClasses() {
        production = new ClassFileImporter()
                .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages(ROOT);
    }

    // ---------------------------------------------------------------------
    // 1. package-by-feature：扁平的 controller / service / repository 包不许再出现
    // ---------------------------------------------------------------------

    @Test
    void controllers_services_repositories_live_in_feature_packages() {
        ArchRule rule = noClasses()
                .that()
                .resideInAnyPackage(
                        ROOT + ".controller", ROOT + ".controller..",
                        ROOT + ".service", ROOT + ".service..",
                        ROOT + ".repository", ROOT + ".repository..")
                .should()
                .beAnnotatedWith("org.springframework.web.bind.annotation.RestController")
                .orShould()
                .beAnnotatedWith("org.springframework.stereotype.Service")
                .orShould()
                .beAnnotatedWith("org.springframework.stereotype.Component")
                .as("controller/service/repository 必须放在 " + ROOT + ".<domain>.{controller|service|repository}，"
                        + "不得放在扁平的顶层包")
                .allowEmptyShould(true);
        rule.check(production);
    }

    @Test
    void controllers_are_named_and_placed_consistently() {
        classes()
                .that()
                .areAnnotatedWith("org.springframework.web.bind.annotation.RestController")
                .should()
                .resideInAPackage(ROOT + ".*.controller")
                .andShould()
                .haveSimpleNameEndingWith("Controller")
                .check(production);
    }

    @Test
    void spring_data_repositories_are_placed_consistently() {
        // ".*.repository" = 恰好一层域名段：com.emie.designpm.<domain>.repository。
        // 扁平的 com.emie.designpm.repository 不匹配 → 直接失败（不依赖 @Repository 注解，
        // Spring Data 的接口本身不带注解也会被这条抓到）。background.repository 合法保留。
        classes()
                .that()
                .areAssignableTo("org.springframework.data.repository.Repository")
                .and()
                .areInterfaces()
                .should()
                .resideInAPackage(ROOT + ".*.repository")
                .check(production);
    }

    // ---------------------------------------------------------------------
    // 2. 分层：不许向上依赖
    // ---------------------------------------------------------------------

    @Test
    void services_do_not_depend_on_controllers() {
        noClasses()
                .that()
                .resideInAPackage(ROOT + "..service..")
                .should()
                .dependOnClassesThat()
                .resideInAPackage(ROOT + "..controller..")
                .check(production);
    }

    @Test
    void repositories_do_not_depend_on_services_or_controllers() {
        noClasses()
                .that()
                .resideInAPackage(ROOT + "..repository..")
                .should()
                .dependOnClassesThat()
                .resideInAnyPackage(ROOT + "..service..", ROOT + "..controller..")
                .check(production);
    }

    @Test
    void entities_do_not_depend_on_controllers() {
        // service 层的例外：entity 通过 @EntityListeners(...SyncListener.class) 的类字面量
        // 引用 sync.service 的 3 个监听器，这是标准 JPA 用法，不算分层违规。
        noClasses()
                .that()
                .resideInAPackage(ROOT + ".entity..")
                .should()
                .dependOnClassesThat()
                .resideInAPackage(ROOT + "..controller..")
                .check(production);
    }

    // ---------------------------------------------------------------------
    // 3. controller 不得新增 repository 依赖
    // ---------------------------------------------------------------------

    @Test
    void controller_repository_dependencies_match_frozen_pairs() throws IOException {
        String packagePrefix = ROOT + ".";
        var current = new TreeSet<String>();
        for (var controller : production) {
            if (!isInLayer(controller.getPackageName(), "controller")) continue;
            for (var dependency : controller.getDirectDependenciesFromSelf()) {
                var target = dependency.getTargetClass();
                if (isInLayer(target.getPackageName(), "repository")) {
                    current.add(controller.getName().substring(packagePrefix.length()) + " -> "
                            + target.getName().substring(packagePrefix.length()));
                }
            }
        }
        var frozen =
                new TreeSet<>(Files.readAllLines(Path.of("src/test/resources/controller-repository-dependencies.txt")));
        assertEquals(frozen, current, "新增仓储访问应经 service。移除旧依赖后同步缩减清单。");
    }

    private boolean isInLayer(String packageName, String layer) {
        return packageName.startsWith(ROOT + ".") && (packageName + ".").contains("." + layer + ".");
    }

    @Test
    void points_never_depends_on_performance() {
        noClasses()
                .that()
                .resideInAPackage(ROOT + ".points..")
                .should()
                .dependOnClassesThat()
                .resideInAPackage(ROOT + ".performance..")
                .as("月度归档从积分域的输入接口读取绩效数据，依赖方向为 performance → points")
                .check(production);
    }

    // ---------------------------------------------------------------------
    // 4. 循环依赖
    // ---------------------------------------------------------------------

    // 分层不成环由上面几条"不向上依赖"的规则保证（services 不依赖 controllers、
    // repositories 不依赖 services/controllers），这里不再单独断言。

    /**
     * 跨业务域循环依赖（project↔points、materialmarket→file/notification/points、
     * file→designrequirement 等）目前 100+ 处，是搬包之后剩下的主要架构债。
     * 需要真正的解耦（下沉共享能力、事件化跨域调用）才能消除。
     * 修完后删掉 @Disabled，让 CI 从此守住。
     */
    @org.junit.jupiter.api.Disabled("基线：跨域循环依赖是已知债，见 docs/adr。解耦后启用")
    @Test
    void feature_domains_are_free_of_cycles() {
        slices().matching(ROOT + ".(*)..").should().beFreeOfCycles().check(production);
    }
}
